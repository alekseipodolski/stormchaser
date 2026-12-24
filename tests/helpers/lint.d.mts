/** Lints the files, given as path → code, with the project config. Returns the violated rules for each path. */
export function lintFiles(files: Record<string, string>): Record<string, string[]>;

/** The names of the folders in src/. */
export function sourceFolders(): string[];
