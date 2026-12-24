import {
  Card,
  DataList,
  EmptyState,
  InviteExpiredIllustration,
  Page,
} from "@caiodgeraldi/goose";
import { usePage } from "@inertiajs/react";
import { withAppLayout } from "../AppLayout";
import { post } from "../post";
import type { SharedProps } from "../types";

type Props = SharedProps & {
  token: string;
  spaceName: string;
  invitedBy: string;
  role: string;
  problem: string | null;
};

export default function Invitation() {
  const { token, spaceName, invitedBy, role, problem, errors } =
    usePage<Props>().props;
  const refusal = problem ?? errors.invitation;

  return (
    <Page
      title={`Convite para ${spaceName}`}
      primaryAction={
        refusal
          ? undefined
          : {
              label: "Entrar no espaço",
              onClick: () =>
                void post(`/convites/${token}/aceitar`).catch(() => {}),
            }
      }
    >
      {refusal ? (
        <Card>
          <EmptyState
            title="Convite indisponível"
            description={refusal}
            illustration={InviteExpiredIllustration}
            action={{ label: "Ir ao Início", href: "/inicio" }}
          />
        </Card>
      ) : (
        <Card title="Convite">
          <DataList
            items={[
              { label: "Convidado por", value: invitedBy },
              { label: "Papel", value: role },
            ]}
          />
        </Card>
      )}
    </Page>
  );
}

Invitation.layout = withAppLayout;
