import type { Activity, ActivityDay } from "@/lib/activity";

const labelFormat = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  timeZone: "UTC",
});

export default function ActivityStreak({ activity }: { activity: Activity }) {
  return (
    <section>
      <h2>Your streak</h2>
      <StreakContent activity={activity} />
    </section>
  );
}

function StreakContent({ activity }: { activity: Activity }) {
  switch (activity.status) {
    case "error":
      return <p className="error">Couldn&apos;t load your streak. Try again later.</p>;
    case "new":
      return <p>Solve your first problem to start a streak.</p>;
    case "loaded":
      return (
        <>
          <p>
            {activity.streak > 0
              ? `${activity.streak} day streak`
              : "Solve a problem today to start a new streak."}
          </p>
          <ol className="activity-row">
            {activity.days.map((day) => (
              <DayCell key={day.date} day={day} />
            ))}
          </ol>
        </>
      );
  }
}

function DayCell({ day }: { day: ActivityDay }) {
  const date = new Date(day.date);
  const label = `${labelFormat.format(date)}: ${day.solved ? "solved" : "no solve"}`;
  return (
    <li className={day.solved ? "activity-day activity-day-solved" : "activity-day"} title={label}>
      <span aria-hidden="true">{date.getUTCDate()}</span>
      <span className="visually-hidden">{label}</span>
    </li>
  );
}
