import type { EditorRequest } from "./editor-request";

export const webEditorRequest: EditorRequest = (tool, input, signal) => fetch("/api/characters/" + tool, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input), signal,
});
