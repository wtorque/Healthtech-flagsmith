// Carries what the visitor typed on the home page over to the chat page.
// Kept only in memory (never in the URL, storage or any server) and read once.
let pending = '';
export const setPendingChat = (text: string) => { pending = text.slice(0, 500); };
export const takePendingChat = (): string => { const p = pending; pending = ''; return p; };
