/** Generic copy used across Studio and Client. */
export const commonMessages = {
  ui: {
    copy: "Copy",
    copied: "Copied",
    copyAria: "Copy {label}",
    copiedAria: "Copied",
  },
  error: {
    somethingWentWrong: "Something went wrong. Please try again.",
    notFound: "We couldn't find what you were looking for.",
    forbidden: "You don't have permission to do that.",
    copyFailed: "Couldn't copy. Select the text and copy it instead.",
  },
} as const;
