from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator




class UserCreate(BaseModel):
    name: str
    email: EmailStr
    password: str

    @field_validator("password")
    @classmethod
    def validate_password(cls, value):
        value = value.strip()

        if not value:
            raise ValueError("Password cannot be blank")

        if len(value) < 8:
            raise ValueError("Password must be at least 8 characters")

        return value


class UserResponse(BaseModel):
    id: int
    name: str
    email: EmailStr

    model_config = ConfigDict(from_attributes=True)


class UserUpdate(BaseModel):
    name: str
    email: EmailStr


class UserProfileUpdate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr

    @field_validator("name")
    @classmethod
    def validate_name(cls, value):
        value = value.strip()
        if len(value) < 2:
            raise ValueError("Name must contain at least 2 characters")
        return value


class PasswordChange(BaseModel):
    current_password: str
    new_password: str

    @field_validator("new_password")
    @classmethod
    def validate_new_password(cls, value):
        value = value.strip()
        if len(value) < 8:
            raise ValueError("New password must be at least 8 characters")
        return value


class UserLogin(BaseModel):
    email: EmailStr
    password: str

class TaskCreate(BaseModel):
    title: str
    description: str | None = None
    status: str = "pending"
    priority: str = Field(
        default="medium",
        pattern="^(low|medium|high)$"
    )
    due_date: str | None = None
    project_id: int

    @field_validator("title")
    @classmethod
    def validate_title(cls, value):
        value = value.strip()

        if not value:
            raise ValueError("Title cannot be blank")

        return value

class TaskUpdate(BaseModel):
    title: str
    description: str | None = None
    status: str
    priority: str = Field(
        pattern="^(low|medium|high)$"
    )
    due_date: str | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, value):
        value = value.strip()

        if not value:
            raise ValueError("Title cannot be blank")

        return value

class SubtaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=1000)

    @field_validator("title")
    @classmethod
    def validate_title(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Subtask title cannot be blank")
        return value


class SubtaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=1000)
    is_completed: bool | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, value):
        if value is None:
            raise ValueError("Subtask title cannot be null")
        value = value.strip()
        if not value:
            raise ValueError("Subtask title cannot be blank")
        return value

    @field_validator("is_completed")
    @classmethod
    def validate_completion(cls, value):
        if value is None:
            raise ValueError("Completion status cannot be null")
        return value


class SubtaskResponse(BaseModel):
    id: int
    title: str
    description: str | None = None
    is_completed: bool
    task_id: int

    model_config = ConfigDict(from_attributes=True)


class TaskResponse(BaseModel):
    id: int
    title: str
    description: str | None
    status: str
    priority: str
    due_date: str | None = None
    project_id: int
    subtasks: list[SubtaskResponse] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)

class QuickAddRequest(BaseModel):
    text: str
    project_id: int


class QuickAddTask(BaseModel):
    title: str
    description: str | None = None
    priority: str = "medium"
    due_date: str | None = None
    project_id: int

class ProjectCreate(BaseModel):
    name: str
    description: str | None = None

class ProjectUpdate(BaseModel):
    name: str
    description: str | None = None


class ProjectResponse(BaseModel):
    id: int
    name: str
    description: str | None
    owner_id: int

    model_config = ConfigDict(from_attributes=True)

class RecurringScheduleCreate(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str | None = Field(default=None, max_length=1000)
    priority: str = Field(default="medium", pattern="^(low|medium|high)$")
    project_id: int
    frequency: str = Field(pattern="^(daily|weekly|monthly)$")
    interval: int = Field(default=1, ge=1, le=30)
    weekdays: list[int] = Field(default_factory=list)
    start_date: str

    @field_validator("title")
    @classmethod
    def validate_title(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Task title cannot be blank")
        return value

    @field_validator("start_date")
    @classmethod
    def validate_start_date(cls, value):
        from datetime import date
        try:
            date.fromisoformat(value)
        except (TypeError, ValueError):
            raise ValueError("Start date must use YYYY-MM-DD format")
        return value

    @field_validator("weekdays")
    @classmethod
    def validate_weekdays(cls, value):
        if any(day not in range(7) for day in value):
            raise ValueError("Weekdays must be numbers from 0 (Monday) to 6 (Sunday)")
        return sorted(set(value))


class RecurringScheduleToggle(BaseModel):
    is_active: bool


class RecurringScheduleResponse(BaseModel):
    id: int
    title: str
    description: str | None = None
    priority: str
    project_id: int
    frequency: str
    interval: int
    weekdays: list[int] = Field(default_factory=list)
    next_due_date: str
    is_active: bool

    model_config = ConfigDict(from_attributes=True)

