import {
  Card,
  EmptyState,
  EventCalendar,
  Page,
  type CalendarEvent,
} from "@caiodgeraldi/goose";
import { router, usePage } from "@inertiajs/react";
import { useState } from "react";
import { withAppLayout } from "../AppLayout";
import { withTask } from "../TaskRows";
import { TaskSheet } from "../TaskSheet";
import type { SharedProps, TaskDetail } from "../types";

type Props = SharedProps & {
  month: string;
  events: (Omit<CalendarEvent, "link" | "end"> & { end: string | null })[];
  task: TaskDetail | null;
};

export default function Calendar() {
  const { month, events, task, today, url } = {
    ...usePage<Props>().props,
    url: usePage().url,
  };
  const [loading, setLoading] = useState(false);

  function changeMonth(next: string) {
    setLoading(true);
    router.get(
      "/calendario",
      { mes: next },
      { preserveState: true, replace: true, onFinish: () => setLoading(false) },
    );
  }

  return (
    <Page title="Calendário">
      <div className="stack">
        {events.length === 0 && !loading && (
          <EmptyState
            title="Nenhuma tarefa neste mês"
            description="Abra uma tarefa e escolha o vencimento para vê-la aqui."
            headingLevel={2}
            action={{ label: "Ver todas", href: "/todas" }}
          />
        )}
        <Card>
          <EventCalendar
            month={month}
            today={today}
            loading={loading}
            onMonthChange={changeMonth}
            events={events.map(({ end, ...event }) => ({
              ...event,
              ...(end ? { end } : {}),
              link: { href: withTask(url, Number(event.id)) },
            }))}
          />
        </Card>
      </div>
      <TaskSheet task={task} />
    </Page>
  );
}

Calendar.layout = withAppLayout;
