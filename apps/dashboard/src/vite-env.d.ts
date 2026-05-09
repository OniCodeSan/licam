/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_AURORA_API_BASE?: string;
  readonly VITE_AURORA_EMBED_ORIGIN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
