using System.Collections.Concurrent;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging;

namespace Junior.Core;

public sealed record RemoteDevice(string Id, string Name, DateTimeOffset CreatedAt, DateTimeOffset LastSeen, bool Local, string Hash);

public sealed record RemoteDeviceInfo(string Id, string Name, DateTimeOffset CreatedAt, DateTimeOffset LastSeen, bool Local, bool Connected);

/// <summary>What the "Connect Mobile Companion" modal shows.</summary>
public sealed record CompanionInfo(
    bool Running,
    int Port,
    bool Lan,
    string HostName,
    string LocalUrl,
    IReadOnlyList<string> LanUrls,
    /// <summary>URL encoded in the QR code: http://192.168.x.x:port/?pair=token (single use, 10 minutes).</summary>
    string? QrUrl,
    string PairingCode,
    DateTimeOffset PairingExpires,
    IReadOnlyList<RemoteDeviceInfo> Devices,
    string? Error);

/// <summary>
/// Module C — companion server. Serves the Junio.r UI over HTTP so it opens in any browser (and on the phone,
/// over Wi-Fi), and bridges commands + live events over a WebSocket using the same JSON protocol as the desktop
/// window. A device pairs once — scanning the QR code (one-time token) or typing the 6-digit code — and then
/// keeps an HttpOnly session cookie. Listens on localhost only until the user turns on phone access.
/// Events pushed to every paired device: "sync" (CompanionSyncState), "review", "terminal", "job".
/// </summary>
public sealed class CompanionServer : IDisposable
{
    private const string Cookie = "jr_session";
    private static readonly TimeSpan CodeLifetime = TimeSpan.FromMinutes(10);
    private static readonly TimeSpan LocalLinkLifetime = TimeSpan.FromMinutes(2);
    private const int MaxMessageBytes = 8 * 1024 * 1024;

    private readonly CommandRouter _router;
    private readonly string _devicesFile;
    private readonly string _webRoot;
    private readonly Lock _gate = new();
    private readonly List<RemoteDevice> _devices;
    private readonly ConcurrentDictionary<Guid, Client> _clients = new();
    private readonly Dictionary<string, DateTimeOffset> _localLinks = [];
    private readonly Dictionary<string, DateTimeOffset> _qrTokens = [];
    private readonly Dictionary<string, (int Count, DateTimeOffset Since)> _failures = [];

    private WebApplication? _app;
    private string _code = "";
    private DateTimeOffset _codeExpires;
    private int _codeFailures;
    private string? _error;

    public int Port { get; private set; }
    public bool Lan { get; private set; }
    public bool Running => _app is not null;

    /// <summary>Pairing code or device list changed.</summary>
    public event Action? Changed;

    private sealed class Client(WebSocket socket, string deviceId, bool local)
    {
        public WebSocket Socket { get; } = socket;
        public string DeviceId { get; } = deviceId;
        public bool Local { get; } = local;
        public SemaphoreSlim SendLock { get; } = new(1, 1);
    }

    internal CompanionServer(CommandRouter router, string dataDir, string webRoot)
    {
        _router = router;
        _webRoot = webRoot;
        _devicesFile = Path.Combine(dataDir, "companion-devices.json");
        _devices = LoadDevices();
        _router.Event += Broadcast;
        NewPairingCode();
    }

    // ------------------------------------------------------------------ lifecycle

    private readonly Lock _startGate = new();

    public void Start(int port, bool lan)
    {
        lock (_startGate) StartLocked(port, lan);
    }

    private void StartLocked(int port, bool lan)
    {
        if (_app is not null) return;
        Exception? last = null;
        for (var p = port; p < port + 10; p++) // the port may be taken by another program
        {
            try
            {
                var app = Build(p, lan);
                Task.Run(() => app.StartAsync()).GetAwaiter().GetResult();
                _app = app;
                Port = p;
                Lan = lan;
                _error = null;
                Changed?.Invoke();
                return;
            }
            catch (IOException ex)
            {
                last = ex;
            }
        }
        _error = last?.Message;
        throw new HostException($"No free port between {port} and {port + 9}.", last);
    }

    public void Restart(int port, bool lan)
    {
        Stop();
        Start(port, lan);
    }

    public void Stop()
    {
        var app = _app;
        _app = null;
        if (app is null) return;
        foreach (var c in _clients.Values) c.Socket.Abort();
        _clients.Clear();
        Task.Run(async () =>
        {
            await app.StopAsync();
            await app.DisposeAsync();
        }).GetAwaiter().GetResult();
    }

    public void Dispose()
    {
        _router.Event -= Broadcast;
        try
        {
            Stop();
        }
        catch (Exception)
        {
            // shutting down anyway
        }
    }

    private WebApplication Build(int port, bool lan)
    {
        var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions { ContentRootPath = AppContext.BaseDirectory });
        builder.Logging.ClearProviders();
        builder.WebHost.ConfigureKestrel(k =>
        {
            k.Limits.MaxRequestBodySize = 1024 * 1024;
            if (lan) k.ListenAnyIP(port);
            else k.ListenLocalhost(port);
        });
        var app = builder.Build();

        app.Use(async (ctx, next) =>
        {
            // Blocks DNS-rebinding: only answer to names that really point at this PC.
            if (!AllowedHost(ctx.Request.Host.Host))
            {
                ctx.Response.StatusCode = StatusCodes.Status400BadRequest;
                return;
            }
            ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
            ctx.Response.Headers["X-Frame-Options"] = "DENY";
            ctx.Response.Headers["Referrer-Policy"] = "no-referrer";
            await next();
        });
        app.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(20) });

        app.MapGet("/api/session", (HttpContext ctx) => Authenticate(ctx) is { } d
            ? Results.Json(new { ok = true, name = d.Name }, Json.Options)
            : Results.Unauthorized());
        app.MapPost("/api/pair", (Delegate)PairAsync);
        app.Map("/bridge", BridgeAsync);

        if (Directory.Exists(_webRoot))
        {
            var files = new PhysicalFileProvider(Path.GetFullPath(_webRoot));
            app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
            app.UseStaticFiles(new StaticFileOptions { FileProvider = files });
            app.MapFallback(async ctx =>
            {
                ctx.Response.ContentType = "text/html; charset=utf-8";
                await ctx.Response.SendFileAsync(files.GetFileInfo("index.html"));
            });
        }
        return app;
    }

    // ------------------------------------------------------------------ pairing

    public void NewPairingCode()
    {
        lock (_gate)
        {
            _code = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
            _codeExpires = DateTimeOffset.UtcNow + CodeLifetime;
            _codeFailures = 0;
        }
        Changed?.Invoke();
    }

    /// <summary>One-time link that logs this PC's default browser in (used by "Open in browser").</summary>
    public string LocalLoginUrl()
    {
        if (_app is null) throw new HostException("Browser access is not running. Restart Junio.r.");
        var link = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
        lock (_gate)
        {
            foreach (var expired in _localLinks.Where(l => l.Value < DateTimeOffset.UtcNow).Select(l => l.Key).ToList())
                _localLinks.Remove(expired);
            _localLinks[link] = DateTimeOffset.UtcNow + LocalLinkLifetime;
        }
        return $"http://localhost:{Port}/?pair={link}";
    }

    /// <summary>Single-use token for the QR code (valid 10 minutes, from any device on the network).</summary>
    private string? QrUrlLocked()
    {
        if (!Running || !Lan) return null;
        var ip = LanAddresses().FirstOrDefault();
        if (ip is null) return null;
        var now = DateTimeOffset.UtcNow;
        foreach (var expired in _qrTokens.Where(t => t.Value < now).Select(t => t.Key).ToList()) _qrTokens.Remove(expired);
        var token = _qrTokens.Where(t => t.Value - now > TimeSpan.FromMinutes(2)).Select(t => t.Key).FirstOrDefault();
        if (token is null)
        {
            token = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
            _qrTokens[token] = now + CodeLifetime;
        }
        return $"http://{ip}:{Port}/?pair={token}";
    }

    private sealed record PairRequest(string? Code, string? Name);

    private async Task<IResult> PairAsync(HttpContext ctx)
    {
        PairRequest? req;
        try
        {
            req = await ctx.Request.ReadFromJsonAsync<PairRequest>(Json.Options);
        }
        catch (JsonException)
        {
            return Results.BadRequest();
        }
        var code = (req?.Code ?? "").Trim();
        var ip = ctx.Connection.RemoteIpAddress?.ToString() ?? "?";
        var loopback = ctx.Connection.RemoteIpAddress is { } a && IPAddress.IsLoopback(a);

        bool ok, local = false;
        lock (_gate)
        {
            if (_failures.TryGetValue(ip, out var f) && f.Count >= 10 && DateTimeOffset.UtcNow - f.Since < TimeSpan.FromMinutes(5))
                return Results.StatusCode(StatusCodes.Status429TooManyRequests);

            if (loopback && _localLinks.Remove(code, out var until) && until > DateTimeOffset.UtcNow)
            {
                ok = local = true;
            }
            else if (code.Length == 32 && _qrTokens.Remove(code, out var qrUntil) && qrUntil > DateTimeOffset.UtcNow)
            {
                ok = true; // scanned QR code
            }
            else
            {
                ok = code.Length == 6 && DateTimeOffset.UtcNow < _codeExpires &&
                     CryptographicOperations.FixedTimeEquals(Encoding.UTF8.GetBytes(code), Encoding.UTF8.GetBytes(_code));
                if (!ok)
                {
                    _failures[ip] = _failures.TryGetValue(ip, out var prev) && DateTimeOffset.UtcNow - prev.Since < TimeSpan.FromMinutes(5)
                        ? (prev.Count + 1, prev.Since)
                        : (1, DateTimeOffset.UtcNow);
                    if (++_codeFailures >= 5) _code = ""; // too many guesses: the PC has to show a new code
                }
            }
        }
        if (!ok) return Results.Json(new { error = "Wrong or expired code." }, Json.Options, statusCode: StatusCodes.Status403Forbidden);

        var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var name = DeviceName(req?.Name, ctx.Request.Headers.UserAgent.ToString(), local);
        var now = DateTimeOffset.UtcNow;
        var device = new RemoteDevice(Guid.NewGuid().ToString("N")[..10], name, now, now, local, Hash(token));
        lock (_gate)
        {
            if (local) _devices.RemoveAll(d => d.Local); // one entry for "this PC" is enough
            _devices.Add(device);
            SaveDevices();
            if (!local) NewCodeLocked(); // a code works once
        }
        Changed?.Invoke();

        ctx.Response.Cookies.Append(Cookie, token, new CookieOptions
        {
            HttpOnly = true,
            SameSite = SameSiteMode.Strict,
            Path = "/",
            MaxAge = TimeSpan.FromDays(365),
        });
        return Results.Json(new { ok = true, name }, Json.Options);
    }

    private void NewCodeLocked()
    {
        _code = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
        _codeExpires = DateTimeOffset.UtcNow + CodeLifetime;
        _codeFailures = 0;
    }

    public void Revoke(string id)
    {
        lock (_gate)
        {
            _devices.RemoveAll(d => d.Id == id);
            SaveDevices();
        }
        foreach (var (key, c) in _clients)
            if (c.DeviceId == id && _clients.TryRemove(key, out _))
                c.Socket.Abort();
        Changed?.Invoke();
    }

    private RemoteDevice? Authenticate(HttpContext ctx)
    {
        if (!ctx.Request.Cookies.TryGetValue(Cookie, out var token) || string.IsNullOrEmpty(token)) return null;
        var hash = Hash(token);
        lock (_gate)
        {
            var i = _devices.FindIndex(d => CryptographicOperations.FixedTimeEquals(Convert.FromHexString(d.Hash), Convert.FromHexString(hash)));
            if (i < 0) return null;
            if (DateTimeOffset.UtcNow - _devices[i].LastSeen > TimeSpan.FromMinutes(5))
            {
                _devices[i] = _devices[i] with { LastSeen = DateTimeOffset.UtcNow };
                SaveDevices();
            }
            return _devices[i];
        }
    }

    // ------------------------------------------------------------------ WebSocket bridge

    private sealed record Request(int Id, string Cmd, JsonElement Args);

    private async Task BridgeAsync(HttpContext ctx)
    {
        if (!ctx.WebSockets.IsWebSocketRequest)
        {
            ctx.Response.StatusCode = StatusCodes.Status400BadRequest;
            return;
        }
        // Only our own page may open the socket (cookies alone would also be sent by other sites).
        var origin = ctx.Request.Headers.Origin.ToString();
        if (!Uri.TryCreate(origin, UriKind.Absolute, out var o) || !string.Equals(o.Authority, ctx.Request.Host.Value, StringComparison.OrdinalIgnoreCase))
        {
            ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }
        if (Authenticate(ctx) is not { } device)
        {
            ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
            return;
        }

        var loopback = ctx.Connection.RemoteIpAddress is { } ip && IPAddress.IsLoopback(ip);
        using var socket = await ctx.WebSockets.AcceptWebSocketAsync();
        var client = new Client(socket, device.Id, device.Local && loopback);
        var key = Guid.NewGuid();
        _clients[key] = client;
        Changed?.Invoke();
        try
        {
            var buffer = new byte[64 * 1024];
            while (socket.State == WebSocketState.Open)
            {
                using var ms = new MemoryStream();
                WebSocketReceiveResult r;
                do
                {
                    r = await socket.ReceiveAsync(buffer, ctx.RequestAborted);
                    if (r.MessageType == WebSocketMessageType.Close) return;
                    ms.Write(buffer, 0, r.Count);
                    if (ms.Length > MaxMessageBytes) return;
                } while (!r.EndOfMessage);

                Request? req;
                try
                {
                    req = JsonSerializer.Deserialize<Request>(ms.ToArray(), Json.Options);
                }
                catch (JsonException)
                {
                    continue;
                }
                if (req is not null) _ = HandleAsync(client, req);
            }
        }
        catch (Exception ex) when (ex is WebSocketException or OperationCanceledException)
        {
            // browser closed or network dropped
        }
        finally
        {
            _clients.TryRemove(key, out _);
            Changed?.Invoke();
        }
    }

    private async Task HandleAsync(Client client, Request req)
    {
        object message;
        try
        {
            var result = await _router.HandleAsync(req.Cmd, req.Args, remote: !client.Local);
            message = new { type = "response", id = req.Id, ok = true, result };
        }
        catch (Exception ex)
        {
            message = new { type = "response", id = req.Id, ok = false, error = ex is HostException ? ex.Message : $"Unexpected error: {ex.Message}" };
        }
        await SendAsync(client, JsonSerializer.SerializeToUtf8Bytes(message, Json.Options));
    }

    private void Broadcast(string name, object payload)
    {
        if (_clients.IsEmpty) return;
        var bytes = JsonSerializer.SerializeToUtf8Bytes(new { type = "event", @event = name, payload }, Json.Options);
        foreach (var c in _clients.Values)
            if (name != "companion" || c.Local) // pairing code and device list stay on the PC
                _ = SendAsync(c, bytes);
    }

    private static async Task SendAsync(Client c, byte[] bytes)
    {
        await c.SendLock.WaitAsync();
        try
        {
            if (c.Socket.State == WebSocketState.Open)
                await c.Socket.SendAsync(bytes, WebSocketMessageType.Text, true, CancellationToken.None);
        }
        catch (Exception ex) when (ex is WebSocketException or ObjectDisposedException or OperationCanceledException)
        {
            // client went away
        }
        finally
        {
            c.SendLock.Release();
        }
    }

    // ------------------------------------------------------------------ info for the UI

    public CompanionInfo Info(AppConfig cfg)
    {
        lock (_gate)
        {
            if (_code.Length == 0 || DateTimeOffset.UtcNow >= _codeExpires) NewCodeLocked();
            var connected = _clients.Values.Select(c => c.DeviceId).ToHashSet();
            var port = Running ? Port : cfg.CompanionPort;
            return new CompanionInfo(
                Running, port, Running ? Lan : cfg.CompanionLan,
                Environment.MachineName,
                $"http://localhost:{port}",
                Running && Lan ? [.. LanAddresses().Select(a => $"http://{a}:{port}")] : [],
                QrUrlLocked(),
                _code, _codeExpires,
                [.. _devices.OrderByDescending(d => d.LastSeen).Select(d => new RemoteDeviceInfo(d.Id, d.Name, d.CreatedAt, d.LastSeen, d.Local, connected.Contains(d.Id)))],
                _error);
        }
    }

    private bool AllowedHost(string host)
    {
        if (host is "localhost" or "127.0.0.1" or "[::1]" or "::1") return true;
        if (!Lan || !IPAddress.TryParse(host.Trim('[', ']'), out var ip)) return false;
        if (DateTime.UtcNow - _lanCache.At > TimeSpan.FromSeconds(30)) _lanCache = (DateTime.UtcNow, LanAddresses());
        return _lanCache.Ips.Any(a => a.Equals(ip));
    }

    private (DateTime At, IReadOnlyList<IPAddress> Ips) _lanCache = (DateTime.MinValue, []);

    /// <summary>Private IPv4 addresses of this PC (Wi-Fi/Ethernet first), what a phone on the same network can reach.</summary>
    public static IReadOnlyList<IPAddress> LanAddresses()
    {
        var list = new List<(IPAddress Ip, int Rank)>();
        try
        {
            foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (nic.OperationalStatus != OperationalStatus.Up || nic.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel)
                    continue;
                var virt = nic.Description.Contains("Virtual", StringComparison.OrdinalIgnoreCase) ||
                           nic.Name.StartsWith("vEthernet", StringComparison.OrdinalIgnoreCase) ||
                           nic.Description.Contains("VMware", StringComparison.OrdinalIgnoreCase);
                foreach (var ua in nic.GetIPProperties().UnicastAddresses)
                {
                    var ip = ua.Address;
                    if (ip.AddressFamily != AddressFamily.InterNetwork || !IsPrivate(ip)) continue;
                    var rank = virt ? 2 : nic.NetworkInterfaceType is NetworkInterfaceType.Wireless80211 or NetworkInterfaceType.Ethernet ? 0 : 1;
                    list.Add((ip, rank));
                }
            }
        }
        catch (NetworkInformationException)
        {
            // no network info available
        }
        return [.. list.OrderBy(x => x.Rank).Select(x => x.Ip).Distinct()];
    }

    private static bool IsPrivate(IPAddress ip)
    {
        var b = ip.GetAddressBytes();
        return b[0] == 10 || (b[0] == 172 && b[1] >= 16 && b[1] <= 31) || (b[0] == 192 && b[1] == 168) || (b[0] == 100 && b[1] >= 64 && b[1] <= 127);
    }

    // ------------------------------------------------------------------ storage

    private static string Hash(string token) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    private static string DeviceName(string? given, string userAgent, bool local)
    {
        if (local) return "This PC (browser)";
        var n = new string((given ?? "").Where(c => !char.IsControl(c)).ToArray()).Trim();
        if (n.Length > 0) return n.Length > 40 ? n[..40] : n;
        if (userAgent.Contains("iPhone")) return "iPhone";
        if (userAgent.Contains("iPad")) return "iPad";
        if (userAgent.Contains("Android")) return "Android phone";
        if (userAgent.Contains("Windows")) return "Windows PC";
        if (userAgent.Contains("Mac OS")) return "Mac";
        return "Browser";
    }

    private List<RemoteDevice> LoadDevices()
    {
        try
        {
            return File.Exists(_devicesFile) ? JsonSerializer.Deserialize<List<RemoteDevice>>(File.ReadAllText(_devicesFile), Json.Options) ?? [] : [];
        }
        catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException)
        {
            return [];
        }
    }

    private void SaveDevices()
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_devicesFile)!);
            File.WriteAllText(_devicesFile, JsonSerializer.Serialize(_devices, Json.Options));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            // best effort
        }
    }
}
