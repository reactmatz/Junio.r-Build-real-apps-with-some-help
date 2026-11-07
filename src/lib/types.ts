// Mirrors desktop/Junior.Core/Models.cs (camelCase JSON).

export type StoryStatus = "todo" | "active" | "inReview" | "done";

export interface Task {
  id: string;
  title: string;
  description: string;
  /** The pedagogical "why" behind the original architecture. */
  architecturalReasoning: string;
  filesToCreate: string[];
  expectedConcepts: string[];
  testCriteria: string[];
  setupCommands: string[];
  estimatedMinutes: number;
  status: StoryStatus;
}

export interface Milestone {
  id: string;
  title: string;
  goal: string;
  tasks: Task[];
}

export interface ArchitectureLayer {
  name: string;
  technology: string;
  responsibility: string;
}

export interface RepositoryAnalysis {
  id: string;
  repoUrl: string;
  owner: string;
  name: string;
  defaultBranch: string;
  summary: string;
  stack: string[];
  architecture: ArchitectureLayer[];
  milestones: Milestone[];
  fileCount: number;
  fileTree: string;
  model: string;
  createdAt: string;
}

export interface CiCdResult {
  testName: string;
  passed: boolean;
  output: string;
}

export interface ReviewComment {
  file: string;
  line: number | null;
  severity: "info" | "warning" | "error";
  message: string;
  suggestion: string | null;
}

export interface PullRequestReview {
  id: string;
  taskId: string;
  number: number;
  title: string;
  status: "APPROVED" | "CHANGES_REQUESTED";
  feedback: string;
  comments: ReviewComment[];
  ciCdResults: CiCdResult[];
  createdAt: string;
}

export interface TerminalLine {
  at: string;
  stream: "stdout" | "stderr" | "system";
  text: string;
}

export interface CompanionSyncState {
  hostName: string;
  projectId: string | null;
  projectName: string | null;
  activeMilestone: Milestone | null;
  activeTask: Task | null;
  doneTasks: number;
  totalTasks: number;
  lastReview: PullRequestReview | null;
  terminalTail: TerminalLine[];
  commandRunning: boolean;
}

export interface ProjectSummary {
  id: string;
  name: string;
  owner: string;
  repoUrl: string;
  stack: string[];
  doneTasks: number;
  totalTasks: number;
  createdAt: string;
}

export interface FileNode {
  path: string;
  name: string;
  isDir: boolean;
  size: number;
  children: FileNode[] | null;
}

export interface JobProgress {
  id: string;
  title: string;
  step: string;
  done: number;
  total: number;
  state: "running" | "done" | "failed" | "cancelled";
}

export type AiProvider = "gemini" | "claude";

export interface Settings {
  provider: AiProvider;
  hasGeminiKey: boolean;
  geminiKeyFromEnv: boolean;
  model: string;
  hasAnthropicKey: boolean;
  anthropicKeyFromEnv: boolean;
  claudeModel: string;
  hasGitHubToken: boolean;
  companionPort: number;
  companionLan: boolean;
}

export interface CompanionDevice {
  id: string;
  name: string;
  createdAt: string;
  lastSeen: string;
  local: boolean;
  connected: boolean;
}

export interface CompanionInfo {
  running: boolean;
  port: number;
  lan: boolean;
  hostName: string;
  localUrl: string;
  lanUrls: string[];
  qrUrl: string | null;
  pairingCode: string;
  pairingExpires: string;
  devices: CompanionDevice[];
  error: string | null;
}
