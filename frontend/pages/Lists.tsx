import { Card, Page, RadioField, Table, TextField } from "@caiodgeraldi/goose";
import { usePage } from "@inertiajs/react";
import { useState } from "react";
import { withAppLayout } from "../AppLayout";
import { FormModal, useErrors, useFormValues } from "../FormModal";
import { ListName, visit } from "../labels";
import type { ListColor, SharedProps, SpaceInfo } from "../types";

export type ColorOption = { value: ListColor; label: string };

type Props = SharedProps & {
  space: SpaceInfo;
  colors: ColorOption[];
  lists: {
    id: number;
    name: string;
    color: ListColor;
    colorName: string;
    taskCount: number;
  }[];
};

export default function Lists() {
  const { space, lists, colors } = usePage<Props>().props;
  const [creating, setCreating] = useState(false);
  const parameters = `/espacos/${space.id}/parametros`;

  return (
    <Page
      title="Listas"
      backLink={{ label: "Parâmetros", ...visit(parameters) }}
      primaryAction={{
        label: "Criar lista",
        icon: "add",
        onClick: () => setCreating(true),
      }}
    >
      <Card>
        <Table
          label="Listas"
          itemName={{ one: "lista", other: "listas" }}
          rows={lists}
          rowId={({ id }) => String(id)}
          nameColumn={{
            id: "name",
            label: "Nome",
            value: ({ name }) => name,
            link: ({ id }) => visit(`/listas/${id}`),
          }}
          columns={[
            {
              id: "color",
              label: "Cor",
              value: ({ colorName, color }) => (
                <ListName name={colorName} color={color} />
              ),
            },
            {
              id: "tasks",
              label: "Tarefas",
              value: ({ taskCount }) => taskCount,
              numeric: true,
            },
          ]}
          emptyState={{ title: "Nenhuma lista" }}
        />
      </Card>
      {creating && (
        <ListModal
          title="Criar lista"
          submitLabel="Criar lista"
          url={`${parameters}/listas/criar`}
          initial={{ name: "", color: "amber" }}
          colors={colors}
          onClose={() => setCreating(false)}
        />
      )}
    </Page>
  );
}

export function ListModal({
  title,
  submitLabel,
  url,
  initial,
  colors,
  onClose,
}: {
  title: string;
  submitLabel: string;
  url: string;
  initial: { name: string; color: string };
  colors: ColorOption[];
  onClose: () => void;
}) {
  const errors = useErrors();
  const { values, changed, text } = useFormValues(initial);
  return (
    <FormModal
      id="list-form"
      title={title}
      submitLabel={submitLabel}
      url={url}
      data={values}
      changed={changed}
      onClose={onClose}
    >
      <TextField
        id="list-name"
        label="Nome"
        maxLength={60}
        value={values.name}
        onChange={text("name")}
        error={errors.name}
      />
      <RadioField
        id="list-color"
        label="Cor"
        name="color"
        options={colors}
        value={values.color}
        onChange={text("color")}
        error={errors.color}
      />
    </FormModal>
  );
}

Lists.layout = withAppLayout;
