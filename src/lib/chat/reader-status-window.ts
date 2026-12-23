import "server-only";
import { statusWindowDisplay, type StatusWindowDisplay } from "@/lib/status-window";

/** AI 지시와 심사에는 값 규칙이 필요하지만 독자의 대화방으로 직렬화할 때는 제외한다. */
export function readerStatusWindow(...args: Parameters<typeof statusWindowDisplay>): StatusWindowDisplay | null {
  const display = statusWindowDisplay(...args);
  if (!display) return null;
  return {
    ...display,
    fields: display.fields.map(field => ({ ...field, hint: "" })),
  };
}
