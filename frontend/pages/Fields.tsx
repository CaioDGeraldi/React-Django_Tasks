import { Card, Page, SwitchField } from "@caiodgeraldi/goose";
import { usePage } from "@inertiajs/react";
import { withAppLayout } from "../AppLayout";
import { visit } from "../labels";
import { post } from "../post";
import type { SharedProps } from "../types";

type FieldName = "location" | "duration" | "tags";

type Props = SharedProps & {
  space: { id: number; name: string };
  fields: Record<FieldName, boolean>;
};

const labels: Record<FieldName, string> = {
  location: "Local",
  duration: "Duração",
  tags: "Etiquetas",
};

export default function Fields() {
  const { space, fields } = usePage<Props>().props;
  return (
    <Page
      title="Campos da tarefa"
      description="Desligado, some da tarefa e da busca; o valor fica."
      backLink={{
        label: "Parâmetros",
        ...visit(`/espacos/${space.id}/parametros`),
      }}
    >
      <Card>
        {(Object.keys(labels) as FieldName[]).map((field) => (
          <SwitchField
            key={field}
            id={`field-${field}`}
            label={labels[field]}
            checked={fields[field]}
            onChange={(event) =>
              void post(`/espacos/${space.id}/parametros/campos/salvar`, {
                ...fields,
                [field]: event.target.checked,
              }).catch(() => {})
            }
          />
        ))}
      </Card>
    </Page>
  );
}

Fields.layout = withAppLayout;
