import {
  Card,
  CheckboxField,
  Page,
  Table,
  TextField,
} from "@caiodgeraldi/goose";
import { usePage } from "@inertiajs/react";
import { useState } from "react";
import { withAppLayout } from "../AppLayout";
import { FormModal, useErrors, useFormValues } from "../FormModal";
import { visit } from "../labels";
import type { SharedProps, SpaceInfo } from "../types";

type Props = SharedProps & {
  space: SpaceInfo;
  statuses: {
    id: number;
    name: string;
    completes: boolean;
    taskCount: number;
  }[];
};

export default function Statuses() {
  const { space, statuses } = usePage<Props>().props;
  const [creating, setCreating] = useState(false);
  const parameters = `/espacos/${space.id}/parametros`;

  return (
    <Page
      title="Situações"
      backLink={{ label: "Parâmetros", ...visit(parameters) }}
      primaryAction={{
        label: "Criar situação",
        icon: "add",
        onClick: () => setCreating(true),
      }}
    >
      <Card>
        <Table
          label="Situações"
          itemName={{ one: "situação", other: "situações" }}
          rows={statuses}
          rowId={({ id }) => String(id)}
          nameColumn={{
            id: "name",
            label: "Nome",
            value: ({ name }) => name,
            link: ({ id }) => visit(`/situacoes/${id}`),
          }}
          columns={[
            {
              id: "completes",
              label: "Conclui a tarefa",
              value: ({ completes }) => (completes ? "Sim" : "Não"),
            },
            {
              id: "tasks",
              label: "Tarefas",
              value: ({ taskCount }) => taskCount,
              numeric: true,
            },
          ]}
          emptyState={{ title: "Nenhuma situação" }}
        />
      </Card>
      {creating && (
        <CreateStatusModal
          url={`${parameters}/situacoes/criar`}
          onClose={() => setCreating(false)}
        />
      )}
    </Page>
  );
}

function CreateStatusModal({
  url,
  onClose,
}: {
  url: string;
  onClose: () => void;
}) {
  const errors = useErrors();
  const { values, changed, text, set } = useFormValues({
    name: "",
    completes: false,
  });
  return (
    <FormModal
      id="create-status-form"
      title="Criar situação"
      submitLabel="Criar situação"
      url={url}
      data={values}
      changed={changed}
      onClose={onClose}
    >
      <TextField
        id="status-name"
        label="Nome"
        maxLength={40}
        value={values.name}
        onChange={text("name")}
        error={errors.name}
      />
      <CheckboxField
        id="status-completes"
        label="Conclui a tarefa"
        checked={values.completes}
        onChange={(event) => set("completes")(event.target.checked)}
      />
    </FormModal>
  );
}

Statuses.layout = withAppLayout;
