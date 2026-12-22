// What an installed plugin imports from the application.
//
//   import { h, useState, ui } from "/@yukifile/sdk.js";
//
// The page puts these on `globalThis.yukifile` before it loads any plugin, so
// a plugin's hooks are the page's own React's. A second copy of React would
// load and then fail at the first hook with a message about neither.
//
// `docs/reference/plugin-sdk.md` says what each one is.
const host = globalThis.yukifile;

export const React = host.React;
export const h = host.React.createElement;
export const Fragment = host.React.Fragment;
export const {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
} = host.React;

export const ui = host.ui;
export const t = host.t;
export const label = host.label;
export const sizeInWords = host.sizeInWords;
