export interface Build {
  /** Hash of the git commit, or null if git was not available. */
  readonly commit: string | null;
  /** The working tree had changes or untracked files, so the commit does not describe the code. */
  readonly dirty: boolean;
  /** Served by `vite dev`: not minified, and the code may have changed since the server started. */
  readonly devServer: boolean;
}

declare const BUILD_INFO: Build;

/** What this page was built from. Vite puts it in, see vite.config.ts. */
export const build = BUILD_INFO;
