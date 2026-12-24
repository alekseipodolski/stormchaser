/** The commit of the working tree and whether the tree differs from it. The commit is null without git. */
export function describeCommit(): { commit: string | null; dirty: boolean };
