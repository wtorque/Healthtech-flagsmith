// Carries what the visitor typed in the home page chat box over to the chat page.
// Kept only in memory (never in the URL, storage or any server) and read once.
// Its presence also means "direct chat": no quick questions first.
interface Handoff { text: string }
let pending: Handoff | null = null;
export const setPendingChat = (text: string) => { pending = { text: text.slice(0, 500) }; };
export const takePendingChat = (): Handoff | null => { const p = pending; pending = null; return p; };
