"use client";

import { webEditorRequest } from "./web-editor-request";
import { toast } from "sonner";
import { TransferFields, type TransferProps } from "./transfer-fields";

export function TransferImport(props: TransferProps) {
  return (
    <TransferFields {...props} requestAi={(source, signal) => webEditorRequest("transfer", { source }, signal)} onDone={mode => {
      props.onDone(mode);
      toast.success("선택한 항목을 초안에 옮겼어요. 내용을 확인한 뒤 저장해 주세요.");
    }} />
  );
}
