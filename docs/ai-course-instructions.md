# Instruções para gerar cursos do Junio.r com qualquer IA

> **Como usar:** cole este arquivo inteiro (ou anexe) em qualquer IA (ChatGPT, Gemini, DeepSeek, Claude, Qwen, Mistral…) e, no final, escreva o tema do curso. Salve a resposta como `nome-do-curso.json` e importe em **Learn → Import course (.json)**.
>
> IAs gratuitas costumam cortar respostas longas. Se isso acontecer, use o **modo por módulo** (seção 9).

---

## 1. Contexto: o que é o Junio.r e a aba Learn

Você (IA) vai criar um curso para a aba **Learn** do **Junio.r**, um app desktop de estudos para desenvolvedores. A aba funciona como o freeCodeCamp, só que **sem vídeos**:

- Cada **lição** tem um texto em Markdown que explica **um** conceito, com exemplos curtos.
- A maioria das lições tem um **exercício**. O aluno digita código em um editor (Monaco, o mesmo do VS Code) e clica em **Check**.
- O app corrige **automaticamente** com "checks" definidos no JSON. A lição fica concluída quando todos os checks passam.
- Os botões **Hint**, **Show solution** e **Reset** usam os campos `hint`, `solution` e `starter`.
- Para `html`, `css` e `javascript`, o código **roda** em uma pré-visualização (iframe isolado) com console. As outras linguagens (C#, Python, SQL, TypeScript, JSX…) **não rodam**: são corrigidas só pelo texto do código.

O aluno usa o curso para **praticar sintaxe digitando**. Por isso, os exercícios devem ser pequenos, objetivos e ligados ao conceito da lição.

---

## 2. Formato de saída (obrigatório)

- Responda com **um único JSON válido**: sem comentários, sem texto antes ou depois e sem bloco ```` ```json ````. Se a sua interface obrigar um bloco de código, use um só.
- Use UTF-8 e escreva no idioma pedido pelo usuário (padrão: o idioma do pedido).
- Todas as strings precisam estar escapadas corretamente (veja a seção 7).

---

## 3. Estrutura do JSON

```text
Curso
└── modules[]            (módulos, na ordem de estudo)
    └── lessons[]        (lições, na ordem de estudo)
        ├── content      (explicação em Markdown)
        └── exercise?    (opcional: exercício com checks)
```

### 3.1 Curso (raiz)

| Campo | Tipo | Obrigatório | Descrição |
| --- | --- | --- | --- |
| `id` | string | recomendado | Identificador em kebab-case, ex.: `python-do-zero`. Reimportar um curso com o mesmo `id` substitui o anterior e mantém o progresso. |
| `title` | string | **sim** | Nome do curso. |
| `description` | string | não | Uma ou duas frases. |
| `level` | string | não | Ex.: `Iniciante`, `Iniciante a intermediário`. |
| `tags` | string[] | não | Até 12 tags, ex.: `["Python", "APIs"]`. |
| `modules` | Module[] | **sim** | Pelo menos um módulo. |

### 3.2 Módulo

| Campo | Tipo | Obrigatório | Descrição |
| --- | --- | --- | --- |
| `id` | string | recomendado | kebab-case, **único no curso inteiro**. |
| `title` | string | **sim** | Nome do módulo. |
| `summary` | string | não | Uma frase sobre o que o módulo cobre. |
| `lessons` | Lesson[] | **sim** | Lições do módulo. |

### 3.3 Lição

| Campo | Tipo | Obrigatório | Descrição |
| --- | --- | --- | --- |
| `id` | string | recomendado | kebab-case, **único no curso inteiro** (não só no módulo). Ex.: `py-listas-fatiamento`. |
| `title` | string | **sim** | Título da lição. |
| `content` | string | **sim** | Explicação em Markdown (seção 5). |
| `exercise` | Exercise | não | Sem exercício, a lição vira "só leitura" e mostra o botão **Mark as read**. Use isso para teoria, história, instalação e conceitos sem código para digitar. |

### 3.4 Exercício

| Campo | Tipo | Obrigatório | Descrição |
| --- | --- | --- | --- |
| `language` | string | **sim** | Linguagem do editor: `html`, `css`, `javascript`, `typescript`, `jsx`, `csharp`, `python`, `sql`, `java`, `go`, `rust`, `json`, `xml`, `yaml`, `shell`… (ids de linguagem do Monaco). |
| `instructions` | string | **sim** | O que o aluno deve digitar, passo a passo (aceita Markdown). Seja exato: nomes de variáveis, valores e funções que os checks exigem **precisam** aparecer aqui. |
| `starter` | string | **sim** | Código inicial do editor. **Não pode passar nos checks** (senão o exercício já começa resolvido). Pode ser vazio (`""`). |
| `solution` | string | **sim** | Uma resposta correta que **passa em todos os checks**. |
| `hint` | string | recomendado | Uma dica que ajuda sem entregar a resposta. |
| `checks` | Check[] | **sim** | De 2 a 5 checks (no mínimo 1). |
| `html` | string | não | Só para `css` e `javascript`: o HTML da página onde o CSS é aplicado ou o script roda (exercícios de DOM). |
| `preview` | string | não | `"tailwind"` carrega o Tailwind CSS na pré-visualização (exercícios `html` com classes Tailwind). `"none"` desliga a execução (ex.: JavaScript com `import`/`export`). |

### 3.5 Check

| `type` | Campos | Passa quando |
| --- | --- | --- |
| `includes` | `value` | o código contém o texto exato de `value` |
| `notIncludes` | `value` | o código **não** contém `value` |
| `regex` | `pattern`, `flags` (opcional) | a **regex JavaScript** casa com o código |
| `js` | `code` | o código JavaScript de `code` retorna um valor verdadeiro (**só** para `html`, `css` e `javascript`) |

Todo check tem `message`: uma frase curta mostrada ao aluno, que descreve o que deve ser feito (ex.: `"Declara a função somar"`). Ela aparece com ✓ ou ✗.

---

## 4. Como escrever bons checks

### 4.1 Regras gerais

1. A `solution` **passa em todos** os checks, e o `starter` **falha em pelo menos um**.
2. Os checks validam **o conceito da lição**, não detalhes irrelevantes.
3. Aceite estilos diferentes e corretos: use `\s*` entre tokens, aceite aspas simples e duplas (`["']`) e, quando fizer sentido, nomes de parâmetro livres.
4. Cada check testa **uma coisa**, com uma `message` clara.
5. Não exija algo que as `instructions` não pediram.

### 4.2 `regex`

- É uma regex **JavaScript** (`new RegExp(pattern, flags)`) aplicada ao código inteiro do aluno.
- Flags úteis: `i` (ignora maiúsculas), `m` (`^` e `$` por linha), `s` (`.` casa quebra de linha).
- Use `[\s\S]*` para "qualquer coisa, inclusive quebras de linha".
- Use retrovisor para nomes livres: `(\w+)\s*=>\s*\1\.Preco` aceita `p => p.Preco` e `x => x.Preco`.
- Lembre que **no JSON** toda barra invertida é dobrada (seção 7).

Exemplos (como ficam **dentro do JSON**):

| Objetivo | `pattern` no JSON |
| --- | --- |
| `print("Olá")` ou `print('Olá')` | `"print\\s*\\(\\s*[\"']Olá[\"']\\s*\\)"` |
| `const total = ...` | `"const\\s+total\\s*="` |
| `for (int i = 0; i < 10; i++)` | `"for\\s*\\(\\s*int\\s+i\\s*=\\s*0\\s*;\\s*i\\s*<\\s*10\\s*;\\s*i\\+\\+\\s*\\)"` |
| `SELECT nome FROM clientes` | `"select\\s+nome\\s+from\\s+clientes"` com `"flags": "i"` |

### 4.3 `includes` / `notIncludes`

- Bons para tokens exatos e curtos: `"value": "async"`, `"value": "<main>"`.
- `notIncludes` serve para proibir o jeito antigo: `"value": "var "` em uma lição sobre `let`/`const`.

### 4.4 `js` (só html, css e javascript)

O código do check roda **depois** do código do aluno, dentro da página de pré-visualização, como uma **função async**:

- `document` é a página (o HTML do aluno, ou o campo `html` em exercícios `css`/`javascript`).
- Variáveis e funções **de nível superior** do script do aluno estão acessíveis.
- `logs` é um array com cada linha impressa por `console.log`/`info`/`warn`/`error`, já convertida em texto.
- `await` funciona. Use `return` com um booleano. Exceções contam como falha.
- Variáveis `let`/`const` de nível superior **são** acessíveis pelo nome, mas não ficam em `window`.

Exemplos:

```js
return typeof somar === 'function' && somar(2, 3) === 5;
return logs.includes('Olá, mundo');
return document.querySelector('h1')?.textContent.trim() === 'Bem-vindo';
return getComputedStyle(document.querySelector('.card')).display === 'flex';
return document.querySelectorAll('ul > li').length === 3;
```

Para medidas em CSS, prefira tolerância: `Math.abs(parseFloat(getComputedStyle(el).gap) - 16) < 1`.

### 4.5 Linguagens que não rodam (C#, Python, SQL, TS, JSX, Java…)

Use só `regex`, `includes` e `notIncludes`. Peça código **curto e bem definido**: nomes exatos de variáveis, métodos e valores nas `instructions`, para que a regex consiga conferir.

---

## 5. Markdown suportado em `content`, `instructions` e `hint`

O app tem um renderizador próprio e simples. Use **somente**:

- Parágrafos separados por uma linha em branco.
- Títulos `###` e `####`, cada um em uma linha sozinha (use `###` para seções dentro da lição).
- Listas com `- item` ou `1. item`, uma por linha.
- **Negrito** com `**texto**` e código inline com `` `código` ``.
- Blocos de código com três crases e linguagem: ```` ```python ```` … ```` ``` ````. As crases de abertura e de fechamento ficam sozinhas na linha.
- Tabelas Markdown simples:

```text
| Coluna A | Coluna B |
| --- | --- |
| valor | valor |
```

**Não use** (aparece como texto cru): links `[texto](url)`, imagens, itálico com `*`/`_`, citações `>`, HTML, listas aninhadas, notas de rodapé ou emojis em excesso.

---

## 6. Diretrizes pedagógicas

- Ordem do básico ao avançado. Cada lição depende só das anteriores.
- **Uma lição = um conceito.** Texto entre 80 e 300 palavras, com 1 a 3 exemplos de código curtos e realistas.
- Explique o **porquê** (quando usar, erro comum, boa prática atual), não só o **como**.
- Use versões e práticas **atuais** da tecnologia e cite a versão quando importar (ex.: "desde o Python 3.10").
- O exercício pratica **exatamente** o conceito da lição e deve levar de 1 a 5 minutos.
- O `starter` dá contexto (dados, esqueleto, comentário `// seu código aqui`) sem resolver.
- Aproximadamente 80% das lições têm exercício. As de só leitura ficam para teoria.
- Tamanho sugerido: 8 a 14 módulos com 4 a 10 lições cada. Se o usuário pedir para seguir a ordem de outro material (livro, curso, ementa), siga exatamente essa ordem.
- Conteúdo **original**: não copie textos de livros, cursos ou documentações. Explique com suas palavras.

---

## 7. Armadilhas de JSON (as que mais quebram a importação)

1. **Barra invertida dobrada.** No JSON, `\` vira `\\`. A regex `\s*\(` fica `"\\s*\\("`. Um `\n` dentro de uma string C# no código (`"Linha1\nLinha2"`) fica `"Linha1\\nLinha2"` no JSON. Para casar com esse texto literal em uma regex, o padrão no JSON é `"Linha1\\\\nLinha2"`.
2. **Quebra de linha** dentro das strings é `\n`. Nunca quebre a linha de verdade dentro de uma string JSON.
3. **Aspas** dentro de strings: `\"`.
4. Tabulação: `\t` (ou use espaços).
5. Sem vírgula sobrando no último item de arrays e objetos.
6. `id`s únicos no curso inteiro, em minúsculas e kebab-case, somente com `a-z`, `0-9` e `-`.
7. O campo `type` dos checks é exatamente `includes`, `notIncludes`, `regex` ou `js`.

---

## 8. Exemplo completo e mínimo

```json
{
  "id": "python-essencial",
  "title": "Python Essencial",
  "description": "Do primeiro print às funções, com exercícios em cada lição.",
  "level": "Iniciante",
  "tags": ["Python"],
  "modules": [
    {
      "id": "py-intro",
      "title": "Primeiros passos",
      "summary": "Instalação, o interpretador e o primeiro programa.",
      "lessons": [
        {
          "id": "py-o-que-e",
          "title": "O que é Python",
          "content": "Python é uma linguagem **interpretada** e de tipagem dinâmica, usada em automação, web, dados e IA.\n\n### Instalação\n\n- Baixe em python.org (versão 3.12 ou mais recente).\n- Confira no terminal:\n\n```bash\npython --version\n```"
        },
        {
          "id": "py-print",
          "title": "Exibindo texto com print",
          "content": "A função `print()` mostra valores no terminal:\n\n```python\nprint(\"Olá, mundo!\")\nprint(\"Soma:\", 2 + 3)\n```\n\nVários argumentos são separados por espaço.",
          "exercise": {
            "language": "python",
            "instructions": "Escreva `print(\"Bem-vindo\")` e, na linha seguinte, `print(\"Total:\", 10 * 2)`.",
            "starter": "# seu código aqui\n",
            "solution": "print(\"Bem-vindo\")\nprint(\"Total:\", 10 * 2)\n",
            "hint": "Texto vai entre aspas; números e contas, não.",
            "checks": [
              { "type": "regex", "pattern": "print\\s*\\(\\s*[\"']Bem-vindo[\"']\\s*\\)", "message": "Exibe \"Bem-vindo\"" },
              { "type": "regex", "pattern": "print\\s*\\(\\s*[\"']Total:[\"']\\s*,\\s*10\\s*\\*\\s*2\\s*\\)", "message": "Exibe Total: com 10 * 2" }
            ]
          }
        }
      ]
    },
    {
      "id": "js-dom",
      "title": "JavaScript no navegador",
      "summary": "Funções e DOM, com execução real.",
      "lessons": [
        {
          "id": "js-funcoes",
          "title": "Funções",
          "content": "Funções agrupam lógica reutilizável:\n\n```javascript\nfunction dobro(n) {\n  return n * 2;\n}\nconsole.log(dobro(4)); // 8\n```",
          "exercise": {
            "language": "javascript",
            "instructions": "Crie a função `somar(a, b)` que retorna `a + b` e exiba `somar(2, 3)` com `console.log`.",
            "starter": "// crie a função somar\n",
            "solution": "function somar(a, b) {\n  return a + b;\n}\nconsole.log(somar(2, 3));\n",
            "hint": "Use return dentro da função.",
            "checks": [
              { "type": "js", "code": "return typeof somar === 'function' && somar(2, 3) === 5;", "message": "somar(2, 3) retorna 5" },
              { "type": "js", "code": "return logs.includes('5');", "message": "Exibe 5 no console" }
            ]
          }
        },
        {
          "id": "js-dom-texto",
          "title": "Alterando texto na página",
          "content": "`document.querySelector` encontra um elemento, e `textContent` troca o texto dele.",
          "exercise": {
            "language": "javascript",
            "html": "<h1 id=\"titulo\">Carregando…</h1>",
            "instructions": "Mude o texto do `#titulo` para `Pronto`.",
            "starter": "",
            "solution": "document.querySelector('#titulo').textContent = 'Pronto';\n",
            "hint": "querySelector('#titulo').textContent = ...",
            "checks": [
              { "type": "includes", "value": "querySelector", "message": "Usa querySelector" },
              { "type": "js", "code": "return document.querySelector('#titulo').textContent === 'Pronto';", "message": "O título mostra Pronto" }
            ]
          }
        }
      ]
    }
  ]
}
```

---

## 9. Modo por módulo (para IAs com limite de resposta)

1. Primeiro peça: **"Gere só o esqueleto: o objeto do curso com `id`, `title`, `description`, `level`, `tags` e a lista de módulos (apenas `id`, `title` e `summary` de cada um), com `lessons` vazio."**
2. Depois, para cada módulo, peça: **"Gere agora o módulo N completo (objeto do módulo com todas as lições), seguindo as instruções. Responda só com o objeto JSON do módulo."**
3. Cole cada módulo no array `modules` do esqueleto, separando por vírgula, e importe o arquivo final.

---

## 10. Checklist antes de responder (a IA deve conferir)

- [ ] É um único JSON válido, sem texto em volta.
- [ ] Todos os `id`s são únicos e em kebab-case.
- [ ] Toda lição tem `title` e `content`.
- [ ] Todo exercício tem `language`, `instructions`, `starter`, `solution` e de 2 a 5 `checks`.
- [ ] A `solution` passa em todos os checks, e o `starter` falha em pelo menos um.
- [ ] Os checks `js` só aparecem em exercícios `html`, `css` ou `javascript`.
- [ ] As regex são JavaScript, com as barras invertidas dobradas no JSON.
- [ ] O Markdown usa só o que a seção 5 permite.

---

## 11. Pedido do usuário

Tema do curso: **<ESCREVA AQUI, ex.: "TypeScript do zero ao avançado", "SQL com PostgreSQL", "Python para automação">**
Idioma: **<ex.: português do Brasil>**
Ordem a seguir (opcional): **<cole aqui a lista de aulas/tópicos de um curso, livro ou ementa>**
