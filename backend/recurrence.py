from calendar import monthrange
from datetime import date, timedelta


def next_occurrence_date(
    after_date: date,
    frequency: str,
    interval: int = 1,
    weekdays: list[int] | None = None,
    anchor_day: int | None = None,
) -> date:
    """Return the next scheduled date strictly after after_date."""
    if interval < 1:
        raise ValueError("Recurrence interval must be at least 1")

    if frequency == "daily":
        return after_date + timedelta(days=interval)

    if frequency == "weekly":
        selected_days = sorted(set(weekdays or [after_date.weekday()]))
        if any(day not in range(7) for day in selected_days):
            raise ValueError("Weekdays must be between 0 and 6")
        monday = after_date - timedelta(days=after_date.weekday())
        # Search only recurrence weeks: current week, then every `interval` weeks.
        for week_offset in range(0, interval * 55, interval):
            week_start = monday + timedelta(weeks=week_offset)
            for weekday in selected_days:
                candidate = week_start + timedelta(days=weekday)
                if candidate > after_date:
                    return candidate
        raise ValueError("Could not calculate the next weekly occurrence")

    if frequency == "monthly":
        months_from_anchor = interval
        total_month = after_date.year * 12 + (after_date.month - 1) + months_from_anchor
        year, month_zero = divmod(total_month, 12)
        month = month_zero + 1
        day = min(anchor_day or after_date.day, monthrange(year, month)[1])
        return date(year, month, day)

    raise ValueError("Frequency must be daily, weekly, or monthly")
