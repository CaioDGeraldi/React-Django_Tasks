import {
  Banner,
  Card,
  CheckboxField,
  ConfirmDialog,
  Form,
  Menu,
  Modal,
  Page,
  QuickEntry,
  TextField,
} from "@caiodgeraldi/goose";
import { usePage } from "@inertiajs/react";
import { useState } from "react";
import { withAppLayout } from "../AppLayout";
import { post } from "../post";
import type { SharedProps } from "../types";

type Status = {
  id: number;
  name: string;
  completes: boolean;
  taskCount: number;
};

type Props = SharedProps & {
  space: { id: number; name: string };
  statuses: Status[];
};

export default function Statuses() {
  const { space, statuses, errors } = usePage<Props>().props;
  const [editing, setEditing] = useState<Status>();
  const [deleting, setDeleting] = useState<Status>();
  const [dismissed, setDismissed] = useState<string>();
  const problem = errors.status !== dismissed ? errors.status : undefined;
  const canDelete = (status: Status) => {
    const others = statuses.filter((other) => other.id !== status.id);
    return (
      others.some((other) => other.completes) &&
      others.some((other) => !other.completes)
    );
  };

  return (
    <Page
      title="Situações"
      backLink={{
        label: "Parâmetros",
        href: `/espacos/${space.id}/parametros`,
      }}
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
        <QuickEntry
          id="new-status"
          label="Nova situação"
          help="Pressione Enter para criar."
          maxLength={40}
          error={editing ? undefined : errors.name}
          onSubmit={(name) =>
            post(`/espacos/${space.id}/parametros/situacoes/criar`, { name })
          }
        />
        <Card>
          <ul className="row-list">
            {statuses.map((status, index) => (
              <li key={status.id}>
                <span className="row-name">
                  <span>{status.name}</span>
                  <span className="row-support">
                    {status.completes ? "Conclui a tarefa" : "Pendente"} ·{" "}
                    {status.taskCount === 1
                      ? "1 tarefa"
                      : `${status.taskCount} tarefas`}
                  </span>
                </span>
                <Menu
                  label={`Ações de ${status.name}`}
                  actions={[
                    {
                      label: "Editar situação",
                      onClick: () => setEditing(status),
                    },
                    ...(index > 0
                      ? [
                          {
                            label: "Mover para cima",
                            onClick: () =>
                              void post(`/situacoes/${status.id}/mover`, {
                                direction: "up",
                              }).catch(() => {}),
                          },
                        ]
                      : []),
                    ...(index < statuses.length - 1
                      ? [
                          {
                            label: "Mover para baixo",
                            onClick: () =>
                              void post(`/situacoes/${status.id}/mover`, {
                                direction: "down",
                              }).catch(() => {}),
                          },
                        ]
                      : []),
                    ...(status.taskCount === 0 && canDelete(status)
                      ? [
                          {
                            label: "Excluir situação",
                            variant: "danger" as const,
                            onClick: () => setDeleting(status),
                          },
                        ]
                      : []),
                  ]}
                />
              </li>
            ))}
          </ul>
        </Card>
      </div>
      {editing && (
        <StatusModal
          key={editing.id}
          status={editing}
          onClose={() => setEditing(undefined)}
        />
      )}
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(undefined)}
        title="Excluir situação?"
        confirmAction={{
          label: "Excluir situação",
          onClick: () => {
            if (deleting)
              void post(`/situacoes/${deleting.id}/excluir`).catch(() => {});
            setDeleting(undefined);
          },
        }}
      >
        <p>“{deleting?.name}” sai das opções de todas as listas.</p>
      </ConfirmDialog>
    </Page>
  );
}

function StatusModal({
  status,
  onClose,
}: {
  status: Status;
  onClose: () => void;
}) {
  const { errors } = usePage<SharedProps>().props;
  const [name, setName] = useState(status.name);
  const [completes, setCompletes] = useState(status.completes);
  return (
    <Modal
      title="Editar situação"
      open
      onClose={onClose}
      unsavedChanges={name !== status.name || completes !== status.completes}
      primaryAction={{
        label: "Salvar situação",
        type: "submit",
        form: "status-form",
      }}
    >
      <Form
        id="status-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          post(`/situacoes/${status.id}/salvar`, { name, completes }).then(
            onClose,
            onClose,
          );
        }}
      >
        <TextField
          id="status-name"
          label="Nome"
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={errors.name}
        />
        <CheckboxField
          id="status-completes"
          label="Conclui a tarefa"
          help="A tarefa nesta situação vai para Concluídas."
          checked={completes}
          onChange={(event) => setCompletes(event.target.checked)}
        />
      </Form>
    </Modal>
  );
}

Statuses.layout = withAppLayout;
