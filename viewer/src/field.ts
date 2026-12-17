/** Whether a key press belongs to a text field or select: the viewer's own shortcuts leave it alone. */
export const isField = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
