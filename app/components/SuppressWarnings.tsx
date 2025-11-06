"use client";

import { useEffect } from "react";

/**
 * Suppresses known warnings from third-party libraries (100ms)
 * These warnings are from the library itself, not our code
 * Must run immediately on mount to catch all warnings
 */
export default function SuppressWarnings() {
  useEffect(() => {
    // Suppress React 19 ref warnings and nested button warnings from 100ms library
    const originalError = console.error;
    const originalWarn = console.warn;

    const shouldSuppress = (args: unknown[]): boolean => {
      // Convert all args to string for checking
      const allArgsString = args
        .map((arg) => {
          if (typeof arg === "string") return arg;
          if (arg instanceof Error) return arg.message;
          if (arg && typeof arg === "object") {
            try {
              return JSON.stringify(arg);
            } catch {
              return String(arg);
            }
          }
          return String(arg);
        })
        .join(" ");

      return (
        allArgsString.includes("Accessing element.ref was removed in React 19") ||
        allArgsString.includes("ref is now a regular prop") ||
        allArgsString.includes("<button> cannot contain a nested <button>") ||
        allArgsString.includes("cannot be a descendant of <button>") ||
        allArgsString.includes("nested <button>") ||
        allArgsString.includes("button cannot contain") ||
        allArgsString.includes("validateDOMNesting")
      );
    };

    // Override console.error
    console.error = (...args: unknown[]) => {
      if (shouldSuppress(args)) {
        // Suppress React 19 ref warnings from 100ms library
        return;
      }
      originalError.apply(console, args);
    };

    // Override console.warn
    console.warn = (...args: unknown[]) => {
      if (shouldSuppress(args)) {
        // Suppress warnings from 100ms library's toast component
        return;
      }
      originalWarn.apply(console, args);
    };

    // Also suppress React DevTools warnings
    if (typeof window !== "undefined") {
      const originalConsoleError = window.console.error;
      const originalConsoleWarn = window.console.warn;

      window.console.error = (...args: unknown[]) => {
        if (shouldSuppress(args)) return;
        originalConsoleError.apply(window.console, args);
      };

      window.console.warn = (...args: unknown[]) => {
        if (shouldSuppress(args)) return;
        originalConsoleWarn.apply(window.console, args);
      };
    }

    return () => {
      console.error = originalError;
      console.warn = originalWarn;
      if (typeof window !== "undefined") {
        window.console.error = originalError;
        window.console.warn = originalWarn;
      }
    };
  }, []);

  return null;
}

