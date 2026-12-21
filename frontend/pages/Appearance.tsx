import {
  AppearanceFields,
  Card,
  GuidanceSettings,
  Page,
  type Appearance as AppearanceValue,
} from "@caiodgeraldi/goose";
import { usePage } from "@inertiajs/react";
import { useState } from "react";
import { withAppLayout } from "../AppLayout";
import { post } from "../post";
import type { SharedProps } from "../types";

export default function Appearance() {
  const { preferences } = usePage<SharedProps>().props;
  const [appearance, setAppearance] = useState<AppearanceValue>({
    theme: preferences.theme,
    textSize: preferences.textSize,
    colorVision: preferences.colorVision,
  });
  const save = (data: Record<string, unknown>) =>
    void post("/preferencias", data).catch(() => {});

  return (
    <Page title="Aparência">
      <div className="stack">
        <Card>
          <AppearanceFields
            value={appearance}
            onChange={(value) => {
              setAppearance(value);
              save({
                theme: value.theme,
                text_size: value.textSize,
                color_vision: value.colorVision,
              });
            }}
          />
        </Card>
        <Card>
          <GuidanceSettings
            mode={preferences.guidanceMode}
            onModeChange={(mode) => save({ guidance_mode: mode })}
            onReset={() => save({ reset_guidance: true })}
          />
        </Card>
      </div>
    </Page>
  );
}

Appearance.layout = withAppLayout;
