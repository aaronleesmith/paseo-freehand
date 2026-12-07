export const effortMetadataKey = "freehand.thinkingEffort";
export const draftEffortEnv = "PASEO_FREEHAND_DRAFT_EFFORT";

export const effortOptions = [
  { value: "default", label: "Default" },
  { value: "none", label: "Off" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "xhigh", label: "Extra High" },
  { value: "max", label: "Max" },
] as const;

export function readEffort(value: unknown) {
  return effortOptions.find((option) => option.value === value && option.value !== "default")?.value;
}
