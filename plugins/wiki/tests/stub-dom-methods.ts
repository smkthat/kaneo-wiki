import { onTestFinished } from "vitest";

// jsdom can omit browser methods or supply its own implementation.
export function stubDomMethods<T extends object>(prototype: T, methods: Partial<T>) {
  for (const [key, value] of Object.entries(methods)) {
    const original = Object.getOwnPropertyDescriptor(prototype, key);
    Object.defineProperty(prototype, key, { configurable: true, writable: true, value });
    onTestFinished(() => {
      if (original) Object.defineProperty(prototype, key, original);
      else Reflect.deleteProperty(prototype, key);
    });
  }
}
