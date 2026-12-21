import { Banner, Card, DataList, Page } from "@caiodgeraldi/goose";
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
      <div className="stack">
        {refusal && (
          <Banner tone="warning" title="Convite indisponível">
            <p>{refusal}</p>
          </Banner>
        )}
        <Card title="Convite">
          <DataList
            items={[
              { label: "Convidado por", value: invitedBy },
              { label: "Papel", value: role },
            ]}
          />
        </Card>
      </div>
    </Page>
  );
}

Invitation.layout = withAppLayout;
