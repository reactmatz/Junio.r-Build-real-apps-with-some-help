import { invoke } from "./bridge";
import type {
  CompanionInfo,
  CompanionSyncState,
  FileNode,
  ProjectSummary,
  PullRequestReview,
  RepositoryAnalysis,
  Settings,
  StoryStatus,
  TerminalLine,
} from "./types";
import type { Course, CourseProgress, CourseSummary } from "./courses";
import type { CardState, Deck, DeckProgress, DeckSummary } from "./quizzes";

/** Typed wrappers around the .NET commands (desktop/Junior.Core/CommandRouter.cs). */
export const api = {
  appInfo: () => invoke<{ version: string; dataDir: string | null; machine: string }>("app_info"),

  getSettings: () => invoke<Settings>("get_settings"),
  saveSettings: (s: {
    provider?: "gemini" | "claude";
    geminiApiKey?: string;
    model?: string;
    anthropicApiKey?: string;
    claudeModel?: string;
    githubToken?: string;
    clearGeminiKey?: boolean;
    clearAnthropicKey?: boolean;
    clearGitHubToken?: boolean;
  }) =>
    invoke<Settings>("save_settings", s),

  // Module A
  analyzeRepository: (repoUrl: string) => invoke<RepositoryAnalysis>("analyze_repository", { repoUrl }),
  cancelJob: () => invoke<null>("cancel_job"),
  importStoryboard: (json: string) => invoke<RepositoryAnalysis>("import_storyboard", { json }),
  createBlankProject: (name?: string) => invoke<RepositoryAnalysis>("create_blank_project", { name }),
  listProjects: () => invoke<ProjectSummary[]>("list_projects"),
  getProject: (id: string) => invoke<RepositoryAnalysis>("get_project", { id }),
  lastProject: () => invoke<string | null>("last_project"),
  deleteProject: (id: string) => invoke<null>("delete_project", { id }),
  setTaskStatus: (projectId: string, taskId: string, status: StoryStatus) =>
    invoke<RepositoryAnalysis>("set_task_status", { projectId, taskId, status }),

  // Workspace
  listFiles: (projectId: string) => invoke<FileNode>("list_files", { projectId }),
  readFile: (projectId: string, path: string) => invoke<string>("read_file", { projectId, path }),
  writeFile: (projectId: string, path: string, content: string) => invoke<null>("write_file", { projectId, path, content }),
  createFolder: (projectId: string, path: string) => invoke<null>("create_folder", { projectId, path }),
  deletePath: (projectId: string, path: string) => invoke<null>("delete_path", { projectId, path }),
  revealWorkspace: (projectId: string) => invoke<null>("reveal_workspace", { projectId }),

  // Module B
  submitPr: (projectId: string, taskId: string) => invoke<PullRequestReview>("submit_pr", { projectId, taskId }),
  listReviews: (projectId: string) => invoke<PullRequestReview[]>("list_reviews", { projectId }),
  askMentor: (projectId: string, question: string, taskId?: string) => invoke<string>("ask_mentor", { projectId, question, taskId }),

  // Learn (courses)
  listCourses: () => invoke<{ courses: CourseSummary[]; done: Record<string, number> }>("list_courses"),
  getCourse: (id: string) => invoke<Course>("get_course", { id }),
  importCourse: (json: string) => invoke<Course>("import_course", { json }),
  deleteCourse: (id: string) => invoke<null>("delete_course", { id }),
  courseProgress: (courseId: string) => invoke<CourseProgress>("course_progress", { courseId }),
  saveLesson: (courseId: string, lessonId: string, change: { code?: string; done?: boolean }) =>
    invoke<CourseProgress>("save_lesson", { courseId, lessonId, ...change }),

  // Quiz (flashcard decks)
  listQuizzes: () => invoke<{ decks: DeckSummary[]; progress: Record<string, DeckProgress> }>("list_quizzes"),
  getQuiz: (id: string) => invoke<Deck>("get_quiz", { id }),
  importQuiz: (json: string) => invoke<Deck>("import_quiz", { json }),
  deleteQuiz: (id: string) => invoke<null>("delete_quiz", { id }),
  saveQuizCard: (deckId: string, cardId: string, s: { box: number; due: string; right: boolean }) => invoke<CardState>("save_quiz_card", { deckId, cardId, ...s }),
  resetQuiz: (deckId: string) => invoke<null>("reset_quiz", { deckId }),
  explainQuizCard: (deckId: string, cardId: string, refresh = false) => invoke<string>("explain_quiz_card", { deckId, cardId, refresh }),
  quizFollowUp: (deckId: string, cardId: string, question: string) => invoke<string>("quiz_follow_up", { deckId, cardId, question }),

  // Terminal
  runCommand: (projectId: string, command: string) => invoke<null>("run_command", { projectId, command }),
  stopCommand: () => invoke<null>("stop_command"),
  terminalTail: () => invoke<{ running: boolean; cwd?: string; lines: TerminalLine[] }>("terminal_tail"),
  clearTerminal: () => invoke<null>("clear_terminal"),

  // Module C
  syncState: () => invoke<CompanionSyncState>("sync_state"),
  companionInfo: () => invoke<CompanionInfo>("companion_info"),
  companionSetLan: (lan: boolean) => invoke<CompanionInfo>("companion_set_lan", { lan }),
  companionNewCode: () => invoke<CompanionInfo>("companion_new_code"),
  companionRevoke: (id: string) => invoke<CompanionInfo>("companion_revoke", { id }),
  openInBrowser: () => invoke<string>("open_in_browser"),
};

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
