import { useComposer, type PluginClientContext } from "@getpaseo/plugin/client";
import { Select } from "@getpaseo/plugin/client/ui";
import { effortMetadataKey, effortOptions, readEffort } from "./shared/effort.ts";

function ThinkingEffort() {
  const composer = useComposer();
  if (composer.context === "agent" || composer.agent.provider !== "freehand") return null;

  return (
    <Select
      title="Thinking effort"
      icon="Brain"
      value={readEffort(composer.agent.metadata[effortMetadataKey]) ?? "default"}
      options={effortOptions}
      onValueChange={({ value }) => composer.setMetadata({
        [effortMetadataKey]: value === "default" ? null : value,
      })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  return client.addComposerItem({ id: "thinking-effort", Component: ThinkingEffort });
}
