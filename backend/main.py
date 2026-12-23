from datetime import date
import time
from fastapi.middleware.cors import CORSMiddleware
from fastapi import Depends, FastAPI, HTTPException, status
from sqlalchemy.orm import Session
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from sqlalchemy.exc import IntegrityError
from jose import JWTError, jwt
from sqlalchemy import func
from algorithms import insertion_sort, linear_search, binary_search
from database import engine, get_db
from quick_add import parse_quick_add
from recurrence import next_occurrence_date
from models import Base, User, Project, Task, Subtask, RecurringSchedule, RecurringInstance
from schemas import (
    UserCreate,
    UserResponse,
    UserUpdate,
    UserProfileUpdate,
    PasswordChange,
    UserLogin,
    TaskCreate,
    TaskUpdate,
    TaskResponse,
    SubtaskCreate,
    SubtaskUpdate,
    SubtaskResponse,
    RecurringScheduleCreate,
    RecurringScheduleToggle,
    RecurringScheduleResponse,
    QuickAddRequest,
    QuickAddTask,
    ProjectCreate,
    ProjectResponse,
    ProjectUpdate,
)
from security import (
    ALGORITHM,
    SECRET_KEY,
    create_access_token,
    hash_password,
    verify_password,
)

Base.metadata.create_all(bind=engine)


app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5500",
        "http://localhost:5500",
        "https://taskflow-frontend-7lye.onrender.com",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
@app.middleware("http")
async def log_requests(request, call_next):
    start_time = time.perf_counter()

    response = await call_next(request)

    process_time = (time.perf_counter() - start_time) * 1000

    print(
        f"{request.method} {request.url.path} - "
        f"{process_time:.2f} ms"
    )

    return response

oauth2_scheme = OAuth2PasswordBearer(
    tokenUrl="login"
)


def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db)
):
    try:
        payload = jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[ALGORITHM]
        )

        user_id = payload.get("sub")

        if user_id is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid authentication credentials"
            )

    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication credentials"
        )

    try:
        user_id = int(user_id)
    except (TypeError, ValueError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication credentials"
        )

    user = db.query(User).filter(User.id == user_id).first()

    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found"
        )

    return user


def _schedule_weekdays(schedule: RecurringSchedule) -> list[int]:
    return schedule.weekdays or []


def _create_next_recurring_task(db: Session, task: Task, owner_id: int) -> bool:
    """Create exactly one next task when a recurring task is completed."""
    instance = db.query(RecurringInstance).filter(
        RecurringInstance.task_id == task.id
    ).first()
    if instance is None or instance.generated_next:
        return False

    schedule = db.query(RecurringSchedule).filter(
        RecurringSchedule.id == instance.schedule_id,
        RecurringSchedule.owner_id == owner_id,
    ).first()
    if schedule is None or not schedule.is_active:
        return False

    next_date = date.fromisoformat(schedule.next_due_date)
    next_task = Task(
        title=schedule.title,
        description=schedule.description,
        status="pending",
        priority=schedule.priority,
        due_date=next_date.isoformat(),
        project_id=schedule.project_id,
    )
    db.add(next_task)
    db.flush()

    db.add(RecurringInstance(
        schedule_id=schedule.id,
        task_id=next_task.id,
        scheduled_date=next_date.isoformat(),
    ))
    instance.generated_next = True
    schedule.next_due_date = next_occurrence_date(
        next_date,
        schedule.frequency,
        schedule.interval,
        _schedule_weekdays(schedule),
        schedule.anchor_day,
    ).isoformat()
    return True


@app.get("/")
def home():
    return {
        "message": "TaskFlow API is running"
    }


@app.get("/test-db")
def test_db(db: Session = Depends(get_db)):
    return {
        "message": "Database session created successfully"
    }


@app.post(
    "/users",
    status_code=status.HTTP_201_CREATED,
    response_model=UserResponse
)
def create_user(
    user: UserCreate,
    db: Session = Depends(get_db)
):
    existing_user = (
        db.query(User)
        .filter(User.email == user.email)
        .first()
    )

    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email already registered"
        )

    new_user = User(
        name=user.name,
        email=user.email,
        password=hash_password(user.password)
    )

    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    return new_user


@app.get("/users", response_model=list[UserResponse])
def get_users(
    current_user: User = Depends(get_current_user),
):
    # Regular accounts can only see their own user record.
    return [current_user]


@app.get("/users/{user_id}", response_model=UserResponse)
def get_user(
    user_id: int,
    current_user: User = Depends(get_current_user),
):
    if user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only access your own account"
        )
    return current_user


@app.put("/users/{user_id}", response_model=UserResponse)
def update_user(
    user_id: int,
    user_data: UserUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only update your own account"
        )

    existing_user = (
        db.query(User)
        .filter(User.email == user_data.email, User.id != current_user.id)
        .first()
    )
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email already registered"
        )

    current_user.name = user_data.name.strip()
    current_user.email = user_data.email
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email already registered"
        )
    db.refresh(current_user)
    return current_user


@app.delete("/users/{user_id}")
def delete_user(
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only delete your own account"
        )

    db.delete(current_user)
    db.commit()
    return {"message": "User deleted successfully"}


@app.get("/me", response_model=UserResponse)
def get_my_profile(current_user: User = Depends(get_current_user)):
    return current_user


@app.put("/me", response_model=UserResponse)
def update_my_profile(
    user_data: UserProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    existing_user = (
        db.query(User)
        .filter(User.email == user_data.email, User.id != current_user.id)
        .first()
    )
    if existing_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email already registered"
        )

    current_user.name = user_data.name
    current_user.email = user_data.email
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email already registered"
        )
    db.refresh(current_user)
    return current_user


@app.post("/me/change-password")
def change_my_password(
    password_data: PasswordChange,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(password_data.current_password, current_user.password):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect"
        )

    if password_data.current_password == password_data.new_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="New password must be different from the current password"
        )

    current_user.password = hash_password(password_data.new_password)
    db.commit()
    return {"message": "Password updated successfully. Use your new password the next time you sign in."}


@app.post("/login")
def login(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db)
):
    user = db.query(User).filter(
        User.email == form_data.username
    ).first()

    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password"
        )

    password_is_correct = verify_password(
        form_data.password,
        user.password
    )

    if not password_is_correct:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password"
        )

    access_token = create_access_token(
        data={"sub": str(user.id)}
    )

    return {
        "access_token": access_token,
        "token_type": "bearer"
    }


@app.post(
    "/recurring-schedules",
    response_model=RecurringScheduleResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_recurring_schedule(
    schedule_data: RecurringScheduleCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    project = db.query(Project).filter(
        Project.id == schedule_data.project_id,
        Project.owner_id == current_user.id,
    ).first()
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this project",
        )

    start_date = date.fromisoformat(schedule_data.start_date)
    weekdays = schedule_data.weekdays
    if schedule_data.frequency == "weekly" and not weekdays:
        weekdays = [start_date.weekday()]

    schedule = RecurringSchedule(
        title=schedule_data.title,
        description=schedule_data.description,
        priority=schedule_data.priority,
        frequency=schedule_data.frequency,
        interval=schedule_data.interval,
        weekdays_csv=",".join(str(day) for day in weekdays) if weekdays else None,
        anchor_day=start_date.day,
        next_due_date=start_date.isoformat(),
        is_active=True,
        project_id=project.id,
        owner_id=current_user.id,
    )
    db.add(schedule)
    db.flush()

    # Create the first occurrence immediately. Further occurrences are created
    # only after the current recurring task is completed.
    first_task = Task(
        title=schedule.title,
        description=schedule.description,
        status="pending",
        priority=schedule.priority,
        due_date=start_date.isoformat(),
        project_id=project.id,
    )
    db.add(first_task)
    db.flush()
    db.add(RecurringInstance(
        schedule_id=schedule.id,
        task_id=first_task.id,
        scheduled_date=start_date.isoformat(),
    ))
    schedule.next_due_date = next_occurrence_date(
        start_date,
        schedule.frequency,
        schedule.interval,
        weekdays,
        schedule.anchor_day,
    ).isoformat()
    db.commit()
    db.refresh(schedule)
    return schedule


@app.get(
    "/recurring-schedules",
    response_model=list[RecurringScheduleResponse],
)
def get_recurring_schedules(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return (
        db.query(RecurringSchedule)
        .filter(RecurringSchedule.owner_id == current_user.id)
        .order_by(RecurringSchedule.is_active.desc(), RecurringSchedule.id.desc())
        .all()
    )


@app.patch(
    "/recurring-schedules/{schedule_id}",
    response_model=RecurringScheduleResponse,
)
def toggle_recurring_schedule(
    schedule_id: int,
    toggle_data: RecurringScheduleToggle,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    schedule = db.query(RecurringSchedule).filter(
        RecurringSchedule.id == schedule_id,
        RecurringSchedule.owner_id == current_user.id,
    ).first()
    if schedule is None:
        raise HTTPException(status_code=404, detail="Recurring schedule not found")
    schedule.is_active = toggle_data.is_active
    db.commit()
    db.refresh(schedule)
    return schedule


@app.delete("/recurring-schedules/{schedule_id}")
def delete_recurring_schedule(
    schedule_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    schedule = db.query(RecurringSchedule).filter(
        RecurringSchedule.id == schedule_id,
        RecurringSchedule.owner_id == current_user.id,
    ).first()
    if schedule is None:
        raise HTTPException(status_code=404, detail="Recurring schedule not found")
    # Remove recurrence links and the rule; already-created tasks are preserved.
    db.query(RecurringInstance).filter(
        RecurringInstance.schedule_id == schedule.id
    ).delete(synchronize_session=False)
    db.delete(schedule)
    db.commit()
    return {"message": "Recurring schedule deleted. Existing tasks were kept."}

@app.post(
    "/tasks",
    response_model=TaskResponse,
    status_code=status.HTTP_201_CREATED
)
def create_task(
    task_data: TaskCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    project = db.query(Project).filter(
        Project.id == task_data.project_id,
        Project.owner_id == current_user.id
    ).first()

    if project is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this project"
        )

    new_task = Task(
        title=task_data.title,
        description=task_data.description,
        status=task_data.status,
        priority=task_data.priority,
        due_date=task_data.due_date,
        project_id=task_data.project_id
    )

    db.add(new_task)
    db.commit()
    db.refresh(new_task)

    return new_task

@app.get(
    "/tasks",
    response_model=list[TaskResponse]
)
def get_tasks(
    sort: str | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    tasks = (
        db.query(Task)
        .join(Project)
        .filter(Project.owner_id == current_user.id)
        .all()
    )

    if sort == "priority":
        priority_order = {
            "high": 1,
            "medium": 2,
            "low": 3
        }

        tasks = insertion_sort(
            tasks,
            lambda task: priority_order[task.priority]
        )

    return tasks

@app.get(
    "/tasks/search",
    response_model=TaskResponse
)
def search_task(
    title: str,
    algo: str = "linear",
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    tasks = (
        db.query(Task)
        .join(Project)
        .filter(Project.owner_id == current_user.id)
        .all()
    )

    if algo == "linear":
        task = linear_search(
            tasks,
            title,
            lambda task: task.title
        )

    elif algo == "binary":
        tasks = insertion_sort(
            tasks,
            lambda task: task.title
        )

        task = binary_search(
            tasks,
            title,
            lambda task: task.title
        )

    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Algorithm must be 'linear' or 'binary'"
        )

    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found"
        )

    return task

@app.post(
    "/tasks/{task_id}/subtasks",
    response_model=SubtaskResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_subtask(
    task_id: int,
    subtask_data: SubtaskCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    parent_task = (
        db.query(Task)
        .join(Project)
        .filter(
            Task.id == task_id,
            Project.owner_id == current_user.id,
        )
        .first()
    )
    if parent_task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found",
        )

    new_subtask = Subtask(
        title=subtask_data.title,
        description=subtask_data.description,
        task_id=parent_task.id,
    )
    db.add(new_subtask)
    db.commit()
    db.refresh(new_subtask)
    return new_subtask


@app.get(
    "/tasks/{task_id}/subtasks",
    response_model=list[SubtaskResponse],
)
def get_subtasks(
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    parent_task = (
        db.query(Task)
        .join(Project)
        .filter(
            Task.id == task_id,
            Project.owner_id == current_user.id,
        )
        .first()
    )
    if parent_task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found",
        )
    return parent_task.subtasks


@app.put(
    "/subtasks/{subtask_id}",
    response_model=SubtaskResponse,
)
def update_subtask(
    subtask_id: int,
    subtask_data: SubtaskUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    subtask = (
        db.query(Subtask)
        .join(Task)
        .join(Project)
        .filter(
            Subtask.id == subtask_id,
            Project.owner_id == current_user.id,
        )
        .first()
    )
    if subtask is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Subtask not found",
        )

    updates = subtask_data.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No subtask fields were provided",
        )

    for field, value in updates.items():
        setattr(subtask, field, value)

    db.commit()
    db.refresh(subtask)
    return subtask


@app.delete("/subtasks/{subtask_id}")
def delete_subtask(
    subtask_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    subtask = (
        db.query(Subtask)
        .join(Task)
        .join(Project)
        .filter(
            Subtask.id == subtask_id,
            Project.owner_id == current_user.id,
        )
        .first()
    )
    if subtask is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Subtask not found",
        )

    db.delete(subtask)
    db.commit()
    return {"message": "Subtask deleted successfully"}


@app.get(
    "/tasks/{task_id}",
    response_model=TaskResponse
)
def get_task(
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    task = (
        db.query(Task)
        .join(Project)
        .filter(
            Task.id == task_id,
            Project.owner_id == current_user.id
        )
        .first()
    )

    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found"
        )

    return task

@app.put(
    "/tasks/{task_id}",
    response_model=TaskResponse
)
def update_task(
    task_id: int,
    task_data: TaskUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    task = (
        db.query(Task)
        .join(Project)
        .filter(
            Task.id == task_id,
            Project.owner_id == current_user.id
        )
        .first()
    )

    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found"
        )

    previous_status = task.status
    task.title = task_data.title
    task.description = task_data.description
    task.status = task_data.status
    task.priority = task_data.priority
    task.due_date = task_data.due_date

    if previous_status != "completed" and task_data.status == "completed":
        _create_next_recurring_task(db, task, current_user.id)

    db.commit()
    db.refresh(task)

    return task

@app.delete("/tasks/{task_id}")
def delete_task(
    task_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    task = (
        db.query(Task)
        .join(Project)
        .filter(
            Task.id == task_id,
            Project.owner_id == current_user.id
        )
        .first()
    )

    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found"
        )

    db.delete(task)
    db.commit()

    return {
        "message": "Task deleted successfully"
    }

@app.get("/projects/statistics")
def project_statistics(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    statistics = (
        db.query(
            Project.id.label("project_id"),
            Project.name.label("project_name"),
            Task.status.label("status"),
            func.count(Task.id).label("task_count")
        )
        .join(Task, Task.project_id == Project.id)
        .filter(Project.owner_id == current_user.id)
        .group_by(
            Project.id,
            Project.name,
            Task.status
        )
        .all()
    )

    return [
        {
            "project_id": row.project_id,
            "project_name": row.project_name,
            "status": row.status,
            "task_count": row.task_count
        }
        for row in statistics
    ]





@app.post(
    "/tasks/quick-add",
    response_model=TaskResponse,
    status_code=status.HTTP_201_CREATED
)
def quick_add_task(
    request: QuickAddRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    try:
        parsed_task = parse_quick_add(
    request.text,
    request.project_id
)

    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(error)
        )

    project = (
    db.query(Project)
    .filter(
        Project.id == parsed_task.project_id,
        Project.owner_id == current_user.id
    )
    .first()
)

    if project is None:
        raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="You do not have access to this project"
    )

    new_task = Task(
        title=parsed_task.title,
        description=parsed_task.description,
        priority=parsed_task.priority,
        due_date=parsed_task.due_date,
        project_id=parsed_task.project_id
    )

    db.add(new_task)
    db.commit()
    db.refresh(new_task)

    return new_task


@app.post(
    "/projects",
    status_code=status.HTTP_201_CREATED,
    response_model=ProjectResponse
)
def create_project(
    project: ProjectCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    new_project = Project(
        name=project.name,
        description=project.description,
        owner_id=current_user.id
    )

    db.add(new_project)
    db.commit()
    db.refresh(new_project)

    return new_project

@app.get(
    "/projects",
    response_model=list[ProjectResponse]
)
def get_projects(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    projects = (
        db.query(Project)
        .filter(Project.owner_id == current_user.id)
        .all()
    )

    return projects




@app.get(
    "/projects/{project_id}",
    response_model=ProjectResponse
)
def get_project(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    project = (
        db.query(Project)
        .filter(
            Project.id == project_id,
            Project.owner_id == current_user.id
        )
        .first()
    )

    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found"
        )

    return project

@app.put(
    "/projects/{project_id}",
    response_model=ProjectResponse
)
def update_project(
    project_id: int,
    project_data: ProjectUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    project = (
        db.query(Project)
        .filter(
            Project.id == project_id,
            Project.owner_id == current_user.id
        )
        .first()
    )

    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found"
        )

    project.name = project_data.name
    project.description = project_data.description

    db.commit()
    db.refresh(project)

    return project

@app.delete("/projects/{project_id}")
def delete_project(
    project_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    project = (
        db.query(Project)
        .filter(
            Project.id == project_id,
            Project.owner_id == current_user.id
        )
        .first()
    )

    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found"
        )

    db.delete(project)
    db.commit()

    return {
        "message": "Project deleted successfully"
    }


