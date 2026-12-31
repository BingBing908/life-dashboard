/// <reference types="vite/client" />

declare module "sql.js/dist/sql-wasm.wasm?url";

/** Pyodide 文件所在的目录名（带版本号），vite.config.ts 的 define 注入 */
declare const __PYODIDE_DIR__: string;
