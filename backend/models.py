from sqlalchemy import Boolean, Column, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import declarative_base, relationship


Base = declarative_base()


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    email = Column(String, unique=True, nullable=False, index=True)
    password = Column(String, nullable=False)

    projects = relationship("Project", back_populates="owner")


class Project(Base):
    __tablename__ = "projects"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    description = Column(String, nullable=True)
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=False)

    owner = relationship("User", back_populates="projects")
    tasks = relationship(
        "Task",
        back_populates="project",
        cascade="all, delete-orphan",
    )
    recurring_schedules = relationship(
        "RecurringSchedule",
        back_populates="project",
        cascade="all, delete-orphan",
    )


class Task(Base):
    __tablename__ = "tasks"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String, nullable=False)
    description = Column(String, nullable=True)
    status = Column(String, nullable=False, default="pending")
    priority = Column(String, nullable=False, default="medium")
    due_date = Column(String, nullable=True)
    project_id = Column(Integer, ForeignKey("projects.id"), nullable=False)

    project = relationship("Project", back_populates="tasks")
    subtasks = relationship(
        "Subtask",
        back_populates="task",
        cascade="all, delete-orphan",
        order_by="Subtask.id",
    )
    recurring_instance = relationship(
        "RecurringInstance",
        back_populates="task",
        cascade="all, delete-orphan",
        uselist=False,
    )


class Subtask(Base):
    __tablename__ = "subtasks"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String, nullable=False)
    description = Column(String, nullable=True)
    is_completed = Column(Boolean, nullable=False, default=False)
    task_id = Column(Integer, ForeignKey("tasks.id"), nullable=False, index=True)

    task = relationship("Task", back_populates="subtasks")


class RecurringSchedule(Base):
    __tablename__ = "recurring_schedules"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String, nullable=False)
    description = Column(String, nullable=True)
    priority = Column(String, nullable=False, default="medium")
    frequency = Column(String, nullable=False)
    interval = Column(Integer, nullable=False, default=1)
    weekdays_csv = Column(String, nullable=True)
    anchor_day = Column(Integer, nullable=False, default=1)
    next_due_date = Column(String, nullable=False)
    is_active = Column(Boolean, nullable=False, default=True)
    project_id = Column(Integer, ForeignKey("projects.id"), nullable=False, index=True)
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)

    project = relationship("Project", back_populates="recurring_schedules")
    instances = relationship(
        "RecurringInstance",
        back_populates="schedule",
        cascade="all, delete-orphan",
    )

    @property
    def weekdays(self):
        if not self.weekdays_csv:
            return []
        return [int(day) for day in self.weekdays_csv.split(",") if day.strip()]


class RecurringInstance(Base):
    __tablename__ = "recurring_instances"
    __table_args__ = (
        UniqueConstraint("schedule_id", "scheduled_date", name="uq_recurring_schedule_date"),
    )

    id = Column(Integer, primary_key=True, index=True)
    schedule_id = Column(Integer, ForeignKey("recurring_schedules.id"), nullable=False, index=True)
    task_id = Column(Integer, ForeignKey("tasks.id"), nullable=False, unique=True, index=True)
    scheduled_date = Column(String, nullable=False)
    generated_next = Column(Boolean, nullable=False, default=False)

    schedule = relationship("RecurringSchedule", back_populates="instances")
    task = relationship("Task", back_populates="recurring_instance")
