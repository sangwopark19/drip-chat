import assert from "node:assert/strict";
import test from "node:test";
import { whenVisible } from "./visible";

test("첫 대사가 잘렸거나 인앱이 뒤에 있으면 기다리고 전체가 보일 때 한 번만 기록한다", () => {
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  let notify!: (ratio: number) => void;
  let disconnected = false;
  const observer = class {
    constructor(callback: (entries: Partial<IntersectionObserverEntry>[]) => void, options: IntersectionObserverInit) {
      assert.equal(options.threshold, 0.99);
      notify = ratio => callback([{ isIntersecting: true, intersectionRatio: ratio }]);
    }
    observe() {}
    disconnect() { disconnected = true; }
  };
  const oldDoc = Object.getOwnPropertyDescriptor(globalThis, "document");
  const oldObserver = Object.getOwnPropertyDescriptor(globalThis, "IntersectionObserver");
  try {
    Object.defineProperty(globalThis, "document", { value: doc, configurable: true });
    Object.defineProperty(globalThis, "IntersectionObserver", { value: observer, configurable: true });
    let seen = 0;
    whenVisible({ isConnected: true } as Element, () => { seen++; }, 0.99);
    notify(0.35);
    assert.equal(seen, 0);
    doc.visibilityState = "hidden";
    notify(1);
    assert.equal(seen, 0);
    doc.visibilityState = "visible";
    doc.dispatchEvent(new Event("visibilitychange"));
    assert.ok(disconnected);
    notify(1);
    assert.equal(seen, 1);
  } finally {
    if (oldDoc) Object.defineProperty(globalThis, "document", oldDoc);
    else Reflect.deleteProperty(globalThis, "document");
    if (oldObserver) Object.defineProperty(globalThis, "IntersectionObserver", oldObserver);
    else Reflect.deleteProperty(globalThis, "IntersectionObserver");
  }
});
