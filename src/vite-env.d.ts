/// <reference types="vite/client" />

interface ImportMetaEnv {
    /** The hosted API server's address, set for the GitHub Pages build. Empty = same site. */
    readonly VITE_API_URL?: string;
}
