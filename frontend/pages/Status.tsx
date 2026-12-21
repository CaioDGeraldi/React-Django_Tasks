import {
  Banner,
  Card,
  CheckboxField,
  ConfirmDialog,
  DataList,
  Page,
  SelectField,
  TextField,
} from "@caiodgeraldi/goose";
import { router, usePage } from "@inertiajs/react";
import { useState } from "react";
import { withAppLayout } from "../AppLayout";
import { FormModal, useErrors, useFormValues } from "../FormModal";
import { countText, EditButton, visit } from "../labels";
import type { Option, SharedProps, SpaceInfo } from "../types";

type StatusInfo = {
  id: number;
  name: string;
  completes: boolean;
  taskCount: number;
  canDelete: boolean;
  afterId: string;
  afterName: string | null;
};

type Props = SharedProps & {
  space: SpaceInfo;
  status: StatusInfo;
  others: Option[];
};

export default function Status() {
  const { space, status, others, errors } = usePage<Props>().props;
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [dismissed, setDismissed] = useState<string>();
  const problem = errors.status !== dismissed ? errors.status : undefined;

  return (
    <Page
      title={status.name}
      backLink={{
        label: "Situações",
        ...visit(`/espacos/${space.id}/parametros/situacoes`),
      }}
      secondaryActions={
        status.canDelete
          ? [
              {
                label: "Excluir situação",
                icon: "delete",
                variant: "danger",
                onClick: () => setDeleting(true),
              },
            ]
          : []
      }
    >
      <div className="stack">
        {problem && (
          <Banner
            tone="danger"
            title="A situação não mudou"
            onDismiss={() => setDismissed(problem)}
          >
            <p>{problem}</p>
          </Banner>
        )}
        <Card title="Situação">
          <DataList
            items={[
              {
                label: "Conclui a tarefa",
                value: status.completes ? "Sim" : "Não",
              },
              {
                label: "Vem depois de",
                value: status.afterName ?? "No começo",
              },
              { label: "Tarefas", value: countText(status.taskCount) },
            ]}
          />
          <EditButton
            label="Editar situação"
            onClick={() => setEditing(true)}
          />
        </Card>
      </div>
      {editing && (
        <EditStatusModal
          status={status}
          others={others}
          onClose={() => setEditing(false)}
        />
      )}
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Excluir situação?"
        confirmAction={{
          label: "Excluir situação",
          icon: "delete",
          onClick: () => {
            setDeleting(false);
            router.post(`/situacoes/${status.id}/excluir`);
          },
        }}
      >
        <p>“{status.name}” sai das opções de todas as tarefas.</p>
      </ConfirmDialog>
    </Page>
  );
}

function EditStatusModal({
  status,
  others,
  onClose,
}: {
  status: StatusInfo;
  others: Option[];
  onClose: () => void;
}) {
  const errors = useErrors();
  const { values, changed, text, set } = useFormValues({
    name: status.name,
    completes: status.completes,
    after: status.afterId,
  });
  return (
    <FormModal
      id="status-form"
      title="Editar situação"
      submitLabel="Salvar situação"
      url={`/situacoes/${status.id}/salvar`}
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
        error={errors.status}
      />
      <SelectField
        id="status-after"
        label="Vem depois de"
        value={values.after}
        onChange={text("after")}
        options={[{ value: "", label: "No começo" }, ...others]}
        error={errors.after}
      />
    </FormModal>
  );
}

Status.layout = withAppLayout;
