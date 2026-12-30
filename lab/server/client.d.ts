export const sections: string[];
export interface User {
  id: string; role: 'faculty' | 'student' | 'coordinator'; name: string; section: string;
}
export interface Problem {
  id: string; title: string; course: string; language: 'javascript' | 'python' | 'c';
  description: string; difficulty: 'Easy' | 'Medium' | 'Hard'; starterCode: string;
  tests: { input: string; expected: string; hidden?: boolean }[]; locked?: boolean;
}
export interface Assignment {
  id: string; problemId: string; problemIds?: string[]; title: string; kind: 'practice' | 'lab' | 'exam';
  section: string; opensAt: string; dueAt: string;
}
export interface Result {
  at: string; passed: number; total: number; error?: string; verified: boolean;
  cases: { input: string; expected: string; hidden?: boolean; actual: string; passed: boolean }[];
}
export interface Attempt {
  id: string; studentId: string; assignmentId: string; code: string;
  status: 'started' | 'submitted'; updatedAt: string; submittedAt?: string;
  changedSinceRun?: boolean; runs: Result[]; events: { type: string; at: string; detail: string }[];
  comments: { authorId: string; text: string; at: string }[];
}
export interface State {
  mode: 'demo' | 'campus'; examReady: boolean; me: User | null;
  users: User[]; problems: Problem[]; assignments: Assignment[];
  attempts: Attempt[]; result?: Result | { postedId: string };
}
export function api(action: 'state' | 'login' | 'logout' | 'post' | 'import' | 'start' |
  'save' | 'run' | 'submit' | 'event' | 'comment', payload?: Record<string, unknown>): Promise<State>;
