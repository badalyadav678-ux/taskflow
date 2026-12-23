/*
 * TaskFlow upgraded frontend
 * Stack: vanilla JavaScript + FastAPI REST API
 * Configure the API URL with window.TASKFLOW_API_URL before this file loads,
 * or use the local default below.
 */

const API_BASE_URL =
    window.TASKFLOW_API_URL ||
    (
        window.location.hostname === "127.0.0.1" ||
        window.location.hostname === "localhost"
            ? "http://127.0.0.1:8000"
            : "https://taskflow-3485.onrender.com"
    );
const TOKEN_KEY = "access_token";
const THEME_KEY = "taskflow_theme";

const state = {
  token: localStorage.getItem(TOKEN_KEY),
  user: null,
  projects: [],
  tasks: [],
  recurringSchedules: [],
  currentView: "dashboard",
  taskFilter: "all",
  taskSearch: "",
  priorityTaskOrder: null,
  calendarDate: new Date(),
  selectedProjectId: null,
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];


function applyTheme(theme, persist = true) {
  const selectedTheme = theme === "light" ? "light" : "dark";
  document.documentElement.dataset.theme = selectedTheme;
  document.documentElement.style.colorScheme = selectedTheme;

  const switchTo = selectedTheme === "dark" ? "light" : "dark";
  const label = switchTo === "light" ? "Light mode" : "Dark mode";
  const iconId = switchTo === "light" ? "i-sun" : "i-moon";
  $$('[data-theme-toggle]').forEach((button) => {
    button.innerHTML = `<svg aria-hidden="true"><use href="#${iconId}"></use></svg><span class="theme-toggle-text">${label}</span>`;
    button.setAttribute("aria-label", `Switch to ${switchTo} mode`);
    button.setAttribute("title", `Switch to ${switchTo} mode`);
    button.setAttribute("aria-pressed", String(selectedTheme === "light"));
  });

  if (persist) {
    try { localStorage.setItem(THEME_KEY, selectedTheme); }
    catch (error) { console.warn("TaskFlow could not save the selected theme.", error); }
  }
}

function initializeTheme() {
  let savedTheme = document.documentElement.dataset.theme || "dark";
  try { savedTheme = localStorage.getItem(THEME_KEY) || savedTheme; }
  catch (error) { console.warn("TaskFlow could not read the saved theme.", error); }
  applyTheme(savedTheme, false);
  $$('[data-theme-toggle]').forEach((button) => {
    button.addEventListener("click", () => {
      const currentTheme = document.documentElement.dataset.theme || "dark";
      applyTheme(currentTheme === "dark" ? "light" : "dark");
    });
  });
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  })[character]);
}

function getAuthHeaders(extraHeaders = {}) {
  const headers = { ...extraHeaders };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;
  return headers;
}

async function apiRequest(path, options = {}) {
  const headers = getAuthHeaders(options.headers || {});
  if (options.body && !(options.body instanceof URLSearchParams) && !headers["Content-Type"] && !headers["content-type"]) {
    headers["Content-Type"] = "application/json";
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
    });
  } catch (error) {
    throw new Error(`Unable to connect to TaskFlow API at ${API_BASE_URL}. Start the FastAPI server and check the API URL.`);
  }

  const raw = await response.text();
  let data = null;
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = { detail: raw };
    }
  }

  if (!response.ok) {
    const detail = data?.detail;
    const message = Array.isArray(detail)
      ? detail.map((item) => item.msg || "Invalid input").join("; ")
      : detail || `Request failed (${response.status})`;
    throw new Error(message);
  }
  return data;
}

function setAuthMessage(message = "", type = "") {
  const element = $("#authMessage");
  element.textContent = message;
  element.className = `form-message${type ? ` ${type}` : ""}`;
}

function showToast(message, type = "success") {
  const region = $("#toastRegion");
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  region.appendChild(toast);
  window.setTimeout(() => toast.remove(), 4200);
}

function showAuthScreen() {
  $("#authScreen").classList.remove("is-hidden");
  $("#appShell").classList.add("is-hidden");
  $("#sidebar").classList.remove("open");
}

function showAppScreen() {
  $("#authScreen").classList.add("is-hidden");
  $("#appShell").classList.remove("is-hidden");
}

function showLoginPanel() {
  $("#loginPanel").classList.remove("is-hidden");
  $("#registerPanel").classList.add("is-hidden");
  setAuthMessage("");
}

function showRegisterPanel() {
  $("#registerPanel").classList.remove("is-hidden");
  $("#loginPanel").classList.add("is-hidden");
  setAuthMessage("");
}

function getInitials(name = "TaskFlow") {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase() || "TF";
}

function renderUser() {
  const name = state.user?.name || "Your account";
  const email = state.user?.email || "Signed in";
  const firstName = name.split(/\s+/)[0] || "there";
  const initials = getInitials(name);
  $("#welcomeName").textContent = firstName;
  $("#sidebarUserName").textContent = name;
  $("#sidebarUserEmail").textContent = email;
  $("#sidebarAvatar").textContent = initials;
  $("#topbarAvatar").textContent = initials;
}

async function loadCurrentUser() {
  if (!state.token) throw new Error("Please sign in to continue.");
  // The API identifies the account from the verified JWT. The browser does not
  // choose a user ID, so it cannot request another person's profile.
  state.user = await apiRequest("/me");
  renderUser();
  renderProfile();
}

function renderProfile() {
  if (!state.user) return;
  const name = state.user.name || "Your account";
  const email = state.user.email || "";
  const initials = getInitials(name);
  if ($("#profileName")) $("#profileName").value = name;
  if ($("#profileEmail")) $("#profileEmail").value = email;
  if ($("#profileDisplayName")) $("#profileDisplayName").textContent = name;
  if ($("#profileDisplayEmail")) $("#profileDisplayEmail").textContent = email;
  if ($("#profileAvatar")) $("#profileAvatar").textContent = initials;
}

async function refreshData(showFeedback = false) {
  const [projects, tasks, recurringSchedules] = await Promise.all([
    apiRequest("/projects"),
    apiRequest("/tasks"),
    apiRequest("/recurring-schedules"),
  ]);
  state.projects = Array.isArray(projects) ? projects : [];
  state.tasks = Array.isArray(tasks) ? tasks : [];
  state.recurringSchedules = Array.isArray(recurringSchedules) ? recurringSchedules : [];
  state.priorityTaskOrder = null;
  renderProjectOptions();
  renderAllViews();
  if (showFeedback) showToast("Workspace updated.");
}

function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateOnly(value) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return null;
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value, options = { day: "numeric", month: "short", year: "numeric" }) {
  const date = parseDateOnly(value);
  if (!date) return value ? String(value) : "No due date";
  return new Intl.DateTimeFormat("en-IN", options).format(date);
}

function getProjectName(projectId) {
  return state.projects.find((project) => project.id === projectId)?.name || "Unassigned project";
}

function getSubtaskStats(task) {
  const subtasks = Array.isArray(task?.subtasks) ? task.subtasks : [];
  const completed = subtasks.filter((subtask) => subtask.is_completed).length;
  const total = subtasks.length;
  return { subtasks, completed, total, percent: total ? Math.round((completed / total) * 100) : 0 };
}

function subtaskSummaryMarkup(task) {
  const stats = getSubtaskStats(task);
  const label = stats.total ? `${stats.completed}/${stats.total} subtasks` : "Add subtasks";
  const progress = stats.total
    ? `<span class="subtask-mini-track"><span style="width:${stats.percent}%"></span></span>`
    : "";
  return `<button class="subtask-summary-link" type="button" data-task-action="edit" data-task-id="${task.id}" aria-label="Manage subtasks for ${escapeHtml(task.title)}">${progress}<span>${label}</span></button>`;
}

function getProjectStats(project) {
  const projectTasks = state.tasks.filter((task) => task.project_id === project.id);
  const completed = projectTasks.filter((task) => task.status === "completed").length;
  const total = projectTasks.length;
  return {
    tasks: projectTasks,
    total,
    completed,
    percent: total ? Math.round((completed / total) * 100) : 0,
  };
}

function getTaskDateLabel(task) {
  const due = parseDateOnly(task.due_date);
  if (!due) return task.due_date ? String(task.due_date) : "No deadline";
  const today = parseDateOnly(localDateString());
  if (task.status !== "completed" && due < today) return `Overdue · ${formatDate(task.due_date, { day: "numeric", month: "short" })}`;
  if (task.due_date === localDateString()) return "Due today";
  return formatDate(task.due_date, { day: "numeric", month: "short" });
}

function isOverdue(task) {
  const due = parseDateOnly(task.due_date);
  const today = parseDateOnly(localDateString());
  return Boolean(due && today && due < today && task.status !== "completed");
}

function renderProjectOptions() {
  const selects = ["#quickAddProject", "#modalTaskProject", "#recurringProject"];
  selects.forEach((selector) => {
    const select = $(selector);
    const selectedValue = select.value;
    select.innerHTML = `<option value="">Select a project</option>`;
    state.projects.forEach((project) => {
      const option = document.createElement("option");
      option.value = String(project.id);
      option.textContent = project.name;
      select.appendChild(option);
    });
    if (state.projects.some((project) => String(project.id) === selectedValue)) {
      select.value = selectedValue;
    }
  });
  const hasProjects = state.projects.length > 0;
  $("#quickAddBtn").disabled = !hasProjects;
  $("#quickAddBtn").title = hasProjects ? "Create a task" : "Create a project first";
}

function renderAllViews() {
  renderDashboard();
  renderTasksView();
  renderKanbanBoard();
  renderProjectsView();
  renderCalendar();
  renderReports();
  renderRecurringView();
  $("#navTaskCount").textContent = String(state.tasks.filter((task) => task.status !== "completed").length);
  const overdueCount = state.tasks.filter(isOverdue).length;
  $("#notificationDot").classList.toggle("is-hidden", overdueCount === 0);
  $("#notificationBtn").title = overdueCount ? `${overdueCount} overdue task(s)` : "No overdue tasks";
}

function renderDashboard() {
  const totalProjects = state.projects.length;
  const totalTasks = state.tasks.length;
  const completed = state.tasks.filter((task) => task.status === "completed").length;
  const inProgress = state.tasks.filter((task) => task.status === "in_progress").length;
  const pending = state.tasks.filter((task) => task.status === "pending" || !task.status).length;
  const active = totalTasks - completed;
  const rate = totalTasks ? Math.round((completed / totalTasks) * 100) : 0;
  const overdue = state.tasks.filter(isOverdue).length;

  $("#statProjects").textContent = String(totalProjects);
  $("#statTasks").textContent = String(totalTasks);
  $("#statActive").textContent = String(active);
  $("#statCompleted").textContent = String(completed);
  $("#statCompletionCaption").textContent = `${rate}% completion rate`;
  $("#completionRate").textContent = `${rate}%`;
  $("#legendCompleted").textContent = String(completed);
  $("#legendProgress").textContent = String(inProgress);
  $("#legendPending").textContent = String(pending);
  const degrees = Math.round(rate * 3.6);
  $("#progressRing").style.background = `conic-gradient(var(--green) ${degrees}deg, var(--ring-track) ${degrees}deg 360deg)`;
  $("#progressInsight").innerHTML = overdue
    ? `<span class="insight-star">✦</span><span>You have <strong>${overdue}</strong> overdue task${overdue === 1 ? "" : "s"}. Review the deadlines and reset your priorities.</span>`
    : `<span class="insight-star">✦</span><span>${totalTasks ? `You've completed ${completed} of ${totalTasks} tasks. Keep your momentum going.` : "Create a project and add your first task to get started."}</span>`;

  const dateText = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());
  $("#todayDate").textContent = dateText.toUpperCase();
  renderFocusTasks();
  renderProjectOverview();
  renderUpcoming();
}

function renderFocusTasks() {
  const container = $("#focusTaskList");
  const today = localDateString();
  const unfinished = state.tasks.filter((task) => task.status !== "completed");
  const ordered = [...unfinished].sort((a, b) => {
    const overdueA = isOverdue(a) ? 0 : 1;
    const overdueB = isOverdue(b) ? 0 : 1;
    if (overdueA !== overdueB) return overdueA - overdueB;
    const dateA = parseDateOnly(a.due_date)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const dateB = parseDateOnly(b.due_date)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    if (dateA !== dateB) return dateA - dateB;
    const priority = { high: 0, medium: 1, low: 2 };
    return (priority[a.priority] ?? 1) - (priority[b.priority] ?? 1);
  }).slice(0, 5);

  if (!ordered.length) {
    container.innerHTML = `<div class="empty-state">${state.tasks.length ? "All caught up. You've completed every task." : "No tasks yet. Add a task to see your focus list."}</div>`;
    return;
  }

  container.innerHTML = ordered.map((task) => {
    const dueClass = isOverdue(task) ? "overdue" : "";
    const dueLabel = task.due_date === today ? "Due today" : getTaskDateLabel(task);
    return `<div class="focus-row">
      <button type="button" class="task-check" data-task-action="toggle" data-task-id="${task.id}" aria-label="Mark ${escapeHtml(task.title)} complete"><svg><use href="#i-check"></use></svg></button>
      <div class="focus-main"><div class="focus-title">${escapeHtml(task.title)}</div><div class="focus-project">${escapeHtml(getProjectName(task.project_id))}</div></div>
      <span class="focus-due ${dueClass}">${escapeHtml(dueLabel)}</span>
    </div>`;
  }).join("");
}

function renderProjectOverview() {
  const body = $("#projectOverviewBody");
  if (!state.projects.length) {
    body.innerHTML = `<tr><td colspan="4" class="table-empty">No projects yet. Create one to get started.</td></tr>`;
    return;
  }
  body.innerHTML = state.projects.slice(0, 5).map((project, index) => {
    const stats = getProjectStats(project);
    const colors = ["#4d8fff", "#a08aff", "#36c98d", "#ffad5c", "#4ec7d9"];
    return `<tr>
      <td><div class="project-name-cell"><i class="project-color" style="background:${colors[index % colors.length]}"></i>${escapeHtml(project.name)}</div></td>
      <td><div class="progress-cell"><div class="progress-track"><div class="progress-fill" style="width:${stats.percent}%"></div></div><span class="progress-number">${stats.percent}%</span></div></td>
      <td>${stats.total}</td><td>${stats.completed} / ${stats.total}</td>
    </tr>`;
  }).join("");
}

function renderUpcoming() {
  const container = $("#upcomingList");
  const today = parseDateOnly(localDateString());
  const items = state.tasks.filter((task) => {
    const due = parseDateOnly(task.due_date);
    return task.status !== "completed" && due && due >= today;
  }).sort((a, b) => parseDateOnly(a.due_date) - parseDateOnly(b.due_date)).slice(0, 3);
  if (!items.length) {
    container.innerHTML = `<div class="empty-state">No upcoming deadlines. Tasks with due dates will appear here.</div>`;
    return;
  }
  container.innerHTML = items.map((task) => {
    const due = parseDateOnly(task.due_date);
    const label = task.due_date === localDateString() ? "Due today" : getProjectName(task.project_id);
    return `<div class="upcoming-item"><div class="upcoming-date"><strong>${due.getDate()}</strong><small>${new Intl.DateTimeFormat("en-IN", { month: "short" }).format(due)}</small></div><div class="upcoming-info"><strong>${escapeHtml(task.title)}</strong><small>${escapeHtml(label)} · ${escapeHtml(task.priority || "medium")} priority</small></div></div>`;
  }).join("");
}

function getFilteredTasks() {
  let tasks = [...state.tasks];
  const today = localDateString();
  if (state.taskFilter === "overdue") tasks = tasks.filter(isOverdue);
  else if (state.taskFilter !== "all") tasks = tasks.filter((task) => task.status === state.taskFilter);
  if (state.selectedProjectId) {
    tasks = tasks.filter((task) => task.project_id === state.selectedProjectId);
  }
  if (state.taskSearch) {
    const query = state.taskSearch.toLowerCase();
    tasks = tasks.filter((task) => `${task.title} ${task.description || ""} ${getProjectName(task.project_id)}`.toLowerCase().includes(query));
  }
  const sort = $("#taskSort").value;
  if (sort === "priority" && state.priorityTaskOrder) {
    const positions = new Map(state.priorityTaskOrder.map((id, index) => [id, index]));
    tasks.sort((a, b) => (positions.get(a.id) ?? 999999) - (positions.get(b.id) ?? 999999));
  } else if (sort === "priority") {
    const rank = { high: 0, medium: 1, low: 2 };
    tasks.sort((a, b) => (rank[a.priority] ?? 1) - (rank[b.priority] ?? 1));
  } else if (sort === "title") {
    tasks.sort((a, b) => a.title.localeCompare(b.title));
  } else {
    tasks.sort((a, b) => {
      const da = parseDateOnly(a.due_date)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      const db = parseDateOnly(b.due_date)?.getTime() ?? Number.MAX_SAFE_INTEGER;
      return da - db;
    });
  }
  return tasks;
}

function renderTasksView() {
  const body = $("#taskTableBody");
  $("#filterAllCount").textContent = String(state.tasks.length);
  const tasks = getFilteredTasks();
  if (!tasks.length) {
    body.innerHTML = `<tr><td colspan="6" class="table-empty">${state.tasks.length ? "No tasks match this filter." : "No tasks yet. Create your first task."}</td></tr>`;
    return;
  }
  body.innerHTML = tasks.map((task) => {
    const status = task.status || "pending";
    const statusLabel = status.replace("_", " ");
    return `<tr>
      <td><div class="task-name-wrap"><button type="button" class="task-check ${status === "completed" ? "is-done" : ""}" data-task-action="toggle" data-task-id="${task.id}" aria-label="Toggle task status"><svg><use href="#i-check"></use></svg></button><div><div class="task-name-text ${status === "completed" ? "completed-task" : ""}">${escapeHtml(task.title)}</div>${task.description ? `<div class="task-description-text">${escapeHtml(task.description)}</div>` : ""}${subtaskSummaryMarkup(task)}</div></div></td>
      <td class="project-cell">${escapeHtml(getProjectName(task.project_id))}</td>
      <td><span class="priority-pill priority-${escapeHtml(task.priority || "medium")}">${escapeHtml(task.priority || "medium")}</span></td>
      <td><span class="status-pill status-${escapeHtml(status)}">${escapeHtml(statusLabel)}</span></td>
      <td class="${isOverdue(task) ? "overdue-text" : ""}">${escapeHtml(formatDate(task.due_date, { day: "numeric", month: "short", year: "numeric" }))}</td>
      <td><div class="row-actions"><button class="row-action" type="button" data-task-action="edit" data-task-id="${task.id}" title="Edit task" aria-label="Edit task"><span>✎</span></button><button class="row-action delete" type="button" data-task-action="delete" data-task-id="${task.id}" title="Delete task" aria-label="Delete task"><span>×</span></button></div></td>
    </tr>`;
  }).join("");
}

function renderKanbanBoard() {
  const board = $("#kanbanBoard");
  const projectFilter = $("#kanbanProjectFilter");
  const searchInput = $("#kanbanSearchInput");
  if (!board || !projectFilter || !searchInput) return;

  const selectedProject = projectFilter.value || "all";
  const projectOptions = ['<option value="all">All projects</option>']
    .concat(state.projects.map((project) => `<option value="${project.id}">${escapeHtml(project.name)}</option>`));
  projectFilter.innerHTML = projectOptions.join("");
  projectFilter.value = state.projects.some((project) => String(project.id) === selectedProject)
    ? selectedProject
    : "all";

  const query = searchInput.value.trim().toLowerCase();
  const projectId = projectFilter.value;
  const tasks = state.tasks.filter((task) => {
    const matchesProject = projectId === "all" || String(task.project_id) === projectId;
    const searchable = `${task.title || ""} ${task.description || ""} ${getProjectName(task.project_id)}`.toLowerCase();
    return matchesProject && (!query || searchable.includes(query));
  });

  const columns = [
    { status: "pending", title: "Pending", description: "Ready to be picked up", accent: "pending" },
    { status: "in_progress", title: "In progress", description: "Work currently underway", accent: "progress" },
    { status: "completed", title: "Completed", description: "Finished and delivered", accent: "completed" },
  ];
  const priorityRank = { high: 0, medium: 1, low: 2 };

  board.innerHTML = columns.map((column) => {
    const columnTasks = tasks
      .filter((task) => (task.status || "pending") === column.status)
      .sort((a, b) => {
        const priorityDifference = (priorityRank[a.priority] ?? 1) - (priorityRank[b.priority] ?? 1);
        if (priorityDifference !== 0) return priorityDifference;
        const dateA = parseDateOnly(a.due_date)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        const dateB = parseDateOnly(b.due_date)?.getTime() ?? Number.MAX_SAFE_INTEGER;
        return dateA - dateB;
      });

    const cards = columnTasks.map((task) => {
      const priority = ["low", "medium", "high"].includes(task.priority) ? task.priority : "medium";
      const dueLabel = getTaskDateLabel(task);
      const dueClass = isOverdue(task) ? "kanban-due overdue-text" : "kanban-due";
      const description = task.description
        ? `<p class="kanban-card-description">${escapeHtml(task.description)}</p>`
        : `<p class="kanban-card-description is-muted">No description added.</p>`;
      return `
        <article class="kanban-card" draggable="true" data-kanban-card data-task-id="${task.id}" aria-label="${escapeHtml(task.title)}. Drag to move between statuses.">
          <div class="kanban-card-top">
            <span class="priority-pill priority-${priority}">${priority}</span>
            <button class="kanban-edit-btn" type="button" data-task-action="edit" data-task-id="${task.id}" aria-label="Edit ${escapeHtml(task.title)}">Edit</button>
          </div>
          <h3>${escapeHtml(task.title)}</h3>
          ${description}
          ${subtaskSummaryMarkup(task)}
          <div class="kanban-card-meta">
            <span class="kanban-project" title="${escapeHtml(getProjectName(task.project_id))}"><svg><use href="#i-folder"></use></svg>${escapeHtml(getProjectName(task.project_id))}</span>
            <span class="${dueClass}"><svg><use href="#i-calendar"></use></svg>${escapeHtml(dueLabel)}</span>
          </div>
          <div class="kanban-card-footer">
            <label class="kanban-move-label" for="kanban-move-${task.id}">Move to</label>
            <select id="kanban-move-${task.id}" class="kanban-move-select" data-kanban-move data-task-id="${task.id}" aria-label="Move ${escapeHtml(task.title)} to another status">
              <option value="pending" ${column.status === "pending" ? "selected" : ""}>Pending</option>
              <option value="in_progress" ${column.status === "in_progress" ? "selected" : ""}>In progress</option>
              <option value="completed" ${column.status === "completed" ? "selected" : ""}>Completed</option>
            </select>
          </div>
        </article>`;
    }).join("");

    return `
      <section class="kanban-column kanban-${column.accent}" aria-labelledby="kanban-heading-${column.status}">
        <header class="kanban-column-header">
          <div class="kanban-column-title-wrap"><span class="kanban-status-dot"></span><div><h2 id="kanban-heading-${column.status}">${column.title}</h2><p>${column.description}</p></div></div>
          <span class="kanban-count" aria-label="${columnTasks.length} tasks">${columnTasks.length}</span>
        </header>
        <div class="kanban-dropzone" data-kanban-dropzone data-status="${column.status}" aria-label="Drop tasks in ${column.title}">
          ${cards || `<div class="kanban-empty"><span>+</span><strong>No tasks here</strong><small>Drag a task into this column.</small></div>`}
        </div>
      </section>`;
  }).join("");

  const anyMatches = tasks.length > 0;
  if (!anyMatches && state.tasks.length) {
    board.insertAdjacentHTML("afterbegin", '<p class="kanban-filter-empty">No tasks match your search or project filter.</p>');
  }
}

async function moveTaskToStatus(taskId, nextStatus) {
  const allowedStatuses = ["pending", "in_progress", "completed"];
  const task = state.tasks.find((item) => item.id === Number(taskId));
  if (!task || !allowedStatuses.includes(nextStatus)) return;

  const currentStatus = task.status || "pending";
  if (currentStatus === nextStatus) return;

  try {
    await apiRequest(`/tasks/${task.id}`, {
      method: "PUT",
      body: JSON.stringify({
        title: task.title,
        description: task.description || null,
        status: nextStatus,
        priority: task.priority || "medium",
        due_date: task.due_date || null,
      }),
    });
    state.priorityTaskOrder = null;
    await refreshData();
    const labels = { pending: "Pending", in_progress: "In progress", completed: "Completed" };
    showToast(`Task moved to ${labels[nextStatus]}.`);
  } catch (error) {
    renderKanbanBoard();
    showToast(error.message || "Unable to move this task.", "error");
  }
}

function renderProjectsView() {
  const container = $("#projectsGrid");
  if (!state.projects.length) {
    container.innerHTML = `<div class="panel empty-state">No projects yet. Create a project to organize your tasks.</div>`;
    return;
  }
  container.innerHTML = state.projects.map((project) => {
    const stats = getProjectStats(project);
    return `<article class="project-card">
      <div class="project-card-top"><div class="project-card-icon"><svg><use href="#i-folder"></use></svg></div><div class="project-card-actions"><button class="row-action" type="button" data-project-action="edit" data-project-id="${project.id}" title="Edit project" aria-label="Edit project">✎</button><button class="row-action delete" type="button" data-project-action="delete" data-project-id="${project.id}" title="Delete project" aria-label="Delete project">×</button></div></div>
      <h3>${escapeHtml(project.name)}</h3><p>${escapeHtml(project.description || "No description added for this project.")}</p>
      <div class="project-card-stats"><span>Completion</span><strong>${stats.percent}%</strong></div><div class="project-progress-track"><span style="width:${stats.percent}%"></span></div>
      <div class="project-card-footer"><span class="project-task-count">${stats.completed} of ${stats.total} tasks completed</span><button class="link-button" type="button" data-project-open-tasks="${project.id}">View tasks <svg><use href="#i-arrow"></use></svg></button></div>
    </article>`;
  }).join("");
}

function renderCalendar() {
  const cursor = state.calendarDate;
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  $("#calendarMonthLabel").textContent = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(cursor);
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - first.getDay());
  const container = $("#calendarGrid");
  const html = [];
  for (let index = 0; index < 42; index += 1) {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    const dateKey = localDateString(date);
    const dayTasks = state.tasks.filter((task) => task.due_date === dateKey);
    const classes = ["calendar-day"];
    if (date.getMonth() !== month) classes.push("is-outside");
    if (dateKey === localDateString()) classes.push("is-today");
    const events = dayTasks.slice(0, 2).map((task) => `<button class="calendar-event ${task.status === "completed" ? "is-completed" : ""}" type="button" data-task-action="edit" data-task-id="${task.id}" title="${escapeHtml(task.title)}">${escapeHtml(task.title)}</button>`).join("");
    const extra = dayTasks.length > 2 ? `<div class="calendar-more">+${dayTasks.length - 2} more</div>` : "";
    html.push(`<div class="${classes.join(" ")}"><span class="calendar-day-number">${date.getDate()}</span>${events}${extra}</div>`);
  }
  container.innerHTML = html.join("");
}

function renderReportBars(containerSelector, rows, palette) {
  const container = $(containerSelector);
  const max = Math.max(1, ...rows.map((row) => row.value));
  container.innerHTML = rows.map((row, index) => {
    const width = row.value ? Math.max(3, (row.value / max) * 100) : 0;
    return `<div><div class="report-bar-head"><span>${escapeHtml(row.label)}</span><strong>${row.value}</strong></div><div class="report-bar-track"><div class="report-bar-fill ${palette[index % palette.length]}" style="width:${width}%"></div></div></div>`;
  }).join("");
}

function renderReports() {
  const total = state.tasks.length;
  const completed = state.tasks.filter((task) => task.status === "completed").length;
  const rate = total ? Math.round((completed / total) * 100) : 0;
  $("#reportCompletion").textContent = `${rate}%`;
  $("#reportOverdue").textContent = String(state.tasks.filter(isOverdue).length);
  $("#reportProjects").textContent = String(state.projects.length);
  renderReportBars("#statusReport", [
    { label: "Completed", value: completed },
    { label: "In progress", value: state.tasks.filter((task) => task.status === "in_progress").length },
    { label: "Pending", value: state.tasks.filter((task) => task.status === "pending" || !task.status).length },
  ], ["green", "", "purple"]);
  renderReportBars("#priorityReport", [
    { label: "High priority", value: state.tasks.filter((task) => task.priority === "high").length },
    { label: "Medium priority", value: state.tasks.filter((task) => task.priority === "medium").length },
    { label: "Low priority", value: state.tasks.filter((task) => task.priority === "low").length },
  ], ["orange", "", "green"]);
  const container = $("#projectReport");
  if (!state.projects.length) {
    container.innerHTML = `<div class="empty-state">Create a project to see its progress here.</div>`;
  } else {
    container.innerHTML = state.projects.map((project) => {
      const stats = getProjectStats(project);
      return `<div class="project-report-row"><strong>${escapeHtml(project.name)}</strong><div class="progress-track"><div class="progress-fill" style="width:${stats.percent}%"></div></div><span>${stats.percent}%</span></div>`;
    }).join("");
  }
}


function getRecurrenceDescription(schedule) {
  const interval = Number(schedule.interval) || 1;
  if (schedule.frequency === "daily") return interval === 1 ? "Every day" : `Every ${interval} days`;
  if (schedule.frequency === "monthly") return interval === 1 ? "Every month" : `Every ${interval} months`;
  const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const days = (schedule.weekdays || []).map((day) => dayNames[day]).filter(Boolean);
  const cadence = interval === 1 ? "Every week" : `Every ${interval} weeks`;
  return `${cadence}${days.length ? ` · ${days.join(", ")}` : ""}`;
}

function renderRecurringView() {
  const schedules = state.recurringSchedules || [];
  const active = schedules.filter((schedule) => schedule.is_active);
  const paused = schedules.length - active.length;
  $("#recurringActiveCount").textContent = String(active.length);
  $("#recurringPausedCount").textContent = String(paused);
  const nextSchedule = active
    .filter((schedule) => schedule.next_due_date)
    .sort((a, b) => String(a.next_due_date).localeCompare(String(b.next_due_date)))[0];
  $("#recurringNextDate").textContent = nextSchedule ? formatDate(nextSchedule.next_due_date, { day: "numeric", month: "short" }) : "—";

  const container = $("#recurringList");
  if (!schedules.length) {
    container.innerHTML = `<div class="empty-state">No recurring tasks yet. Create one to get started.</div>`;
    return;
  }

  container.innerHTML = schedules.map((schedule) => {
    const project = getProjectName(schedule.project_id);
    const activeClass = schedule.is_active ? "is-active" : "is-paused";
    const statusLabel = schedule.is_active ? "Active" : "Paused";
    const nextLabel = schedule.is_active ? `Next task · ${formatDate(schedule.next_due_date)}` : "No new tasks will be generated";
    const priorityLabel = (schedule.priority || "medium").replace(/^./, (letter) => letter.toUpperCase());
    return `<article class="recurring-card ${activeClass}">
      <div class="recurring-card-main">
        <div class="recurring-card-title-row"><span class="recurring-icon"><svg><use href="#i-repeat"></use></svg></span><div class="recurring-card-title"><h3>${escapeHtml(schedule.title)}</h3><span class="recurring-status ${activeClass}">${statusLabel}</span></div></div>
        ${schedule.description ? `<p class="recurring-description">${escapeHtml(schedule.description)}</p>` : ""}
        <div class="recurring-meta"><span><svg><use href="#i-calendar"></use></svg>${escapeHtml(getRecurrenceDescription(schedule))}</span><span><svg><use href="#i-folder"></use></svg>${escapeHtml(project)}</span><span class="priority-${escapeHtml(schedule.priority)}">${priorityLabel} priority</span></div>
      </div>
      <div class="recurring-card-side"><strong>${escapeHtml(nextLabel)}</strong><div class="recurring-actions"><button class="btn btn-ghost btn-small" type="button" data-recurring-action="toggle" data-schedule-id="${schedule.id}">${schedule.is_active ? "Pause" : "Resume"}</button><button class="btn btn-ghost btn-small recurring-delete" type="button" data-recurring-action="delete" data-schedule-id="${schedule.id}">Delete</button></div></div>
    </article>`;
  }).join("");
}

function openRecurringModal() {
  $("#recurringModalForm").reset();
  const today = localDateString();
  $("#recurringStartDate").value = today;
  $("#recurringFrequency").value = "daily";
  $("#recurringInterval").value = "1";
  updateRecurringFrequencyFields();
  const projectSelect = $("#recurringProject");
  if (state.projects.length === 1) projectSelect.value = String(state.projects[0].id);
  openModal("recurringModal");
}

function updateRecurringFrequencyFields() {
  const frequency = $("#recurringFrequency").value;
  const interval = Number($("#recurringInterval").value) || 1;
  $("#recurringWeekdaysSection").classList.toggle("is-hidden", frequency !== "weekly");
  const units = { daily: interval === 1 ? "day" : "days", weekly: interval === 1 ? "week" : "weeks", monthly: interval === 1 ? "month" : "months" };
  $("#recurringIntervalHint").textContent = `Repeats every ${interval} ${units[frequency] || "days"}.`;
}

async function saveRecurringSchedule(event) {
  event.preventDefault();
  const frequency = $("#recurringFrequency").value;
  const weekdays = $$(".recurring-weekday:checked").map((input) => Number(input.value));
  if (frequency === "weekly" && !weekdays.length) {
    showToast("Select at least one weekday for a weekly schedule.", "error");
    return;
  }
  const payload = {
    title: $("#recurringTitle").value.trim(),
    description: $("#recurringDescription").value.trim() || null,
    priority: $("#recurringPriority").value,
    project_id: Number($("#recurringProject").value),
    frequency,
    interval: Number($("#recurringInterval").value),
    weekdays: frequency === "weekly" ? weekdays : [],
    start_date: $("#recurringStartDate").value,
  };
  if (!payload.project_id) {
    showToast("Create a project before adding a recurring task.", "error");
    return;
  }
  const button = $("#saveRecurringBtn");
  button.disabled = true;
  try {
    await apiRequest("/recurring-schedules", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    closeModal("recurringModal");
    await refreshData();
    switchView("recurring");
    showToast("Recurring task created. The first task is now in your workspace.");
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    button.disabled = false;
  }
}

async function toggleRecurringSchedule(scheduleId) {
  const schedule = state.recurringSchedules.find((item) => item.id === Number(scheduleId));
  if (!schedule) return;
  try {
    await apiRequest(`/recurring-schedules/${schedule.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_active: !schedule.is_active }),
    });
    await refreshData();
    showToast(schedule.is_active ? "Recurring schedule paused." : "Recurring schedule resumed.");
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function deleteRecurringSchedule(scheduleId) {
  const schedule = state.recurringSchedules.find((item) => item.id === Number(scheduleId));
  if (!schedule) return;
  if (!window.confirm(`Delete the recurring schedule “${schedule.title}”? Tasks already created will be kept.`)) return;
  try {
    await apiRequest(`/recurring-schedules/${schedule.id}`, { method: "DELETE" });
    await refreshData();
    showToast("Recurring schedule deleted. Existing tasks were kept.");
  } catch (error) {
    showToast(error.message, "error");
  }
}


function switchView(viewName) {
  if (!$("#view-" + viewName)) return;
  state.currentView = viewName;
  $$(".view").forEach((view) => view.classList.add("is-hidden"));
  $("#view-" + viewName).classList.remove("is-hidden");
  $$(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.view === viewName));
  const viewTitles = { profile: "Profile & security", tasks: "My Tasks", board: "Kanban board", recurring: "Recurring tasks" };
  const title = viewTitles[viewName] || viewName.charAt(0).toUpperCase() + viewName.slice(1);
  $("#breadcrumbCurrent").textContent = title;
  if (viewName === "profile") renderProfile();
  $("#sidebar").classList.remove("open");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function openModal(id) {
  $("#" + id).classList.remove("is-hidden");
  const focusTargets = { taskModal: "#modalTaskTitle", projectModal: "#modalProjectName", recurringModal: "#recurringTitle" };
  const input = $(focusTargets[id] || "#modalTaskTitle");
  window.setTimeout(() => input.focus(), 30);
}

function closeModal(id) {
  $("#" + id).classList.add("is-hidden");
}

function renderSubtasks(task) {
  const manager = $("#subtasksManager");
  const list = $("#subtaskList");
  if (!manager || !list) return;
  manager.classList.toggle("is-hidden", !task);
  if (!task) return;

  const stats = getSubtaskStats(task);
  $("#subtaskProgressLabel").textContent = `${stats.completed} / ${stats.total} completed`;
  $("#subtaskProgressFill").style.width = `${stats.percent}%`;
  $("#subtaskProgressTrack").setAttribute("aria-valuenow", String(stats.percent));

  if (!stats.total) {
    list.innerHTML = '<p class="subtask-empty">No subtasks yet. Add the first step below.</p>';
    return;
  }

  list.innerHTML = stats.subtasks.map((subtask) => `
    <div class="subtask-row ${subtask.is_completed ? "is-completed" : ""}" data-subtask-id="${subtask.id}">
      <label class="subtask-row-main">
        <input type="checkbox" data-subtask-toggle="${subtask.id}" ${subtask.is_completed ? "checked" : ""} aria-label="Mark ${escapeHtml(subtask.title)} ${subtask.is_completed ? "incomplete" : "complete"}" />
        <span>${escapeHtml(subtask.title)}</span>
      </label>
      <button class="subtask-delete-btn" type="button" data-subtask-delete="${subtask.id}" aria-label="Delete subtask ${escapeHtml(subtask.title)}" title="Delete subtask">×</button>
    </div>
  `).join("");
}

function renderSubtasksForTaskId(taskId) {
  const task = state.tasks.find((item) => item.id === Number(taskId));
  renderSubtasks(task || null);
}

async function addSubtask() {
  const taskId = Number($("#editingTaskId").value);
  const titleInput = $("#newSubtaskTitle");
  const title = titleInput.value.trim();
  if (!taskId || !title) {
    if (!title) titleInput.focus();
    return;
  }

  const button = $("#addSubtaskBtn");
  button.disabled = true;
  try {
    await apiRequest(`/tasks/${taskId}/subtasks`, {
      method: "POST",
      body: JSON.stringify({ title }),
    });
    titleInput.value = "";
    await refreshData();
    renderSubtasksForTaskId(taskId);
    titleInput.focus();
    showToast("Subtask added.");
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    button.disabled = false;
  }
}

async function toggleSubtask(subtaskId, isCompleted) {
  const taskId = Number($("#editingTaskId").value);
  try {
    await apiRequest(`/subtasks/${Number(subtaskId)}`, {
      method: "PUT",
      body: JSON.stringify({ is_completed: isCompleted }),
    });
    await refreshData();
    renderSubtasksForTaskId(taskId);
    showToast(isCompleted ? "Subtask completed." : "Subtask reopened.");
  } catch (error) {
    renderSubtasksForTaskId(taskId);
    showToast(error.message, "error");
  }
}

async function deleteSubtask(subtaskId) {
  const taskId = Number($("#editingTaskId").value);
  const task = state.tasks.find((item) => item.id === taskId);
  if (!window.confirm("Delete this subtask?")) return;
  try {
    await apiRequest(`/subtasks/${Number(subtaskId)}`, { method: "DELETE" });
    await refreshData();
    renderSubtasksForTaskId(taskId);
    showToast("Subtask deleted.");
  } catch (error) {
    renderSubtasks(task || null);
    showToast(error.message, "error");
  }
}

function openTaskModal(task = null, defaultProjectId = "") {
  $("#taskModalForm").reset();
  $("#editingTaskId").value = task ? String(task.id) : "";
  $("#taskModalTitle").textContent = task ? "Edit task" : "Create a task";
  $("#saveTaskBtn").textContent = task ? "Save changes" : "Create task";
  $("#modalTaskTitle").value = task?.title || "";
  $("#modalTaskDescription").value = task?.description || "";
  $("#modalTaskStatus").value = task?.status || "pending";
  $("#modalTaskPriority").value = task?.priority || "medium";
  $("#modalTaskDueDate").value = parseDateOnly(task?.due_date) ? task.due_date : "";
  $("#modalTaskProject").value = task ? String(task.project_id) : String(defaultProjectId || "");
  $("#modalTaskProject").disabled = Boolean(task);
  $("#taskModalProjectHint").classList.toggle("is-hidden", !task);
  $("#newSubtaskTitle").value = "";
  renderSubtasks(task);
  openModal("taskModal");
}

function openProjectModal(project = null) {
  $("#projectModalForm").reset();
  $("#editingProjectId").value = project ? String(project.id) : "";
  $("#projectModalTitle").textContent = project ? "Edit project" : "Create a project";
  $("#saveProjectBtn").textContent = project ? "Save changes" : "Create project";
  $("#modalProjectName").value = project?.name || "";
  $("#modalProjectDescription").value = project?.description || "";
  openModal("projectModal");
}

async function saveTask(event) {
  event.preventDefault();
  const id = $("#editingTaskId").value;
  const payload = {
    title: $("#modalTaskTitle").value.trim(),
    description: $("#modalTaskDescription").value.trim() || null,
    status: $("#modalTaskStatus").value,
    priority: $("#modalTaskPriority").value,
    due_date: $("#modalTaskDueDate").value || null,
  };
  if (!payload.title) return;
  if (!id) payload.project_id = Number($("#modalTaskProject").value);
  if (!id && !payload.project_id) {
    showToast("Create a project before adding a task.", "error");
    return;
  }
  const button = $("#saveTaskBtn");
  button.disabled = true;
  try {
    await apiRequest(id ? `/tasks/${id}` : "/tasks", {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(payload),
    });
    closeModal("taskModal");
    await refreshData();
    showToast(id ? "Task updated successfully." : "Task created successfully.");
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    button.disabled = false;
  }
}

async function saveProject(event) {
  event.preventDefault();
  const id = $("#editingProjectId").value;
  const payload = {
    name: $("#modalProjectName").value.trim(),
    description: $("#modalProjectDescription").value.trim() || null,
  };
  if (!payload.name) return;
  const button = $("#saveProjectBtn");
  button.disabled = true;
  try {
    await apiRequest(id ? `/projects/${id}` : "/projects", {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(payload),
    });
    closeModal("projectModal");
    await refreshData();
    showToast(id ? "Project updated successfully." : "Project created successfully.");
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    button.disabled = false;
  }
}

async function toggleTask(taskId) {
  const task = state.tasks.find((item) => item.id === Number(taskId));
  if (!task) return;
  const nextStatus = task.status === "completed" ? "pending" : "completed";
  try {
    await apiRequest(`/tasks/${task.id}`, {
      method: "PUT",
      body: JSON.stringify({
        title: task.title,
        description: task.description,
        status: nextStatus,
        priority: task.priority,
        due_date: task.due_date,
      }),
    });
    await refreshData();
    showToast(nextStatus === "completed" ? "Task marked as completed." : "Task moved back to pending.");
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function deleteTask(taskId) {
  const task = state.tasks.find((item) => item.id === Number(taskId));
  if (!task || !window.confirm(`Delete "${task.title}"? This cannot be undone.`)) return;
  try {
    await apiRequest(`/tasks/${task.id}`, { method: "DELETE" });
    await refreshData();
    showToast("Task deleted.");
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function deleteProject(projectId) {
  const project = state.projects.find((item) => item.id === Number(projectId));
  if (!project || !window.confirm(`Delete project "${project.name}" and its tasks? This cannot be undone.`)) return;
  try {
    await apiRequest(`/projects/${project.id}`, { method: "DELETE" });
    await refreshData();
    showToast("Project deleted.");
  } catch (error) {
    showToast(error.message, "error");
  }
}

async function handleQuickAdd(event) {
  event.preventDefault();
  const text = $("#quickAddInput").value.trim();
  const projectId = Number($("#quickAddProject").value);
  if (!text || !projectId) return;
  const button = $("#quickAddBtn");
  button.disabled = true;
  try {
    const task = await apiRequest("/tasks/quick-add", {
      method: "POST",
      body: JSON.stringify({ text, project_id: projectId }),
    });
    $("#quickAddForm").reset();
    await refreshData();
    showToast(`Quick task created: ${task.title}`);
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    button.disabled = state.projects.length === 0;
  }
}

async function loadPriorityTaskOrder() {
  try {
    const sortedTasks = await apiRequest("/tasks?sort=priority");
    state.priorityTaskOrder = sortedTasks.map((task) => task.id);
  } catch (error) {
    showToast(`Priority sort unavailable: ${error.message}`, "error");
  }
  renderTasksView();
}

function exportTasksCsv() {
  const headers = ["Task", "Description", "Project", "Status", "Priority", "Due date"];
  const rows = state.tasks.map((task) => [
    task.title,
    task.description || "",
    getProjectName(task.project_id),
    task.status || "pending",
    task.priority || "medium",
    task.due_date || "",
  ]);
  const quote = (value) => `"${String(value).replace(/"/g, '""')}"`;
  const csv = [headers, ...rows].map((row) => row.map(quote).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `taskflow-tasks-${localDateString()}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast("Task report exported as CSV.");
}

async function signIn(email, password) {
  const formData = new URLSearchParams();
  formData.append("username", email);
  formData.append("password", password.trim());
  const result = await apiRequest("/login", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: formData,
  });
  state.token = result.access_token;
  localStorage.setItem(TOKEN_KEY, state.token);
  await loadCurrentUser();
  showAppScreen();
  switchView("dashboard");
  await refreshData();
}

async function handleLogin(event) {
  event.preventDefault();
  const button = $("#loginForm button[type='submit']");
  button.disabled = true;
  setAuthMessage("Signing in...");
  try {
    await signIn($("#loginEmail").value.trim(), $("#loginPassword").value);
    $("#loginForm").reset();
    setAuthMessage("");
  } catch (error) {
    state.token = null;
    localStorage.removeItem(TOKEN_KEY);
    setAuthMessage(error.message, "error");
  } finally {
    button.disabled = false;
  }
}

async function handleRegister(event) {
  event.preventDefault();
  const button = $("#registerForm button[type='submit']");
  const name = $("#registerName").value.trim();
  const email = $("#registerEmail").value.trim();
  const password = $("#registerPassword").value.trim();
  if (password.trim().length < 8) {
    setAuthMessage("Password must contain at least 8 characters.", "error");
    return;
  }
  button.disabled = true;
  setAuthMessage("Creating your account...");
  try {
    await apiRequest("/users", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    });
    setAuthMessage("Account created. Signing you in...", "success");
    await signIn(email, password);
    $("#registerForm").reset();
    setAuthMessage("");
    showToast("Welcome to TaskFlow. Your account is ready.");
  } catch (error) {
    setAuthMessage(error.message, "error");
  } finally {
    button.disabled = false;
  }
}

async function saveProfile(event) {
  event.preventDefault();
  const button = $("#saveProfileBtn");
  const payload = {
    name: $("#profileName").value.trim(),
    email: $("#profileEmail").value.trim(),
  };
  if (payload.name.length < 2) {
    showToast("Name must contain at least 2 characters.", "error");
    return;
  }

  button.disabled = true;
  try {
    state.user = await apiRequest("/me", { method: "PUT", body: JSON.stringify(payload) });
    renderUser();
    renderProfile();
    showToast("Profile updated successfully.");
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    button.disabled = false;
  }
}

async function changePassword(event) {
  event.preventDefault();
  const currentPassword = $("#currentPassword").value;
  const newPassword = $("#newPassword").value;
  const confirmPassword = $("#confirmPassword").value;
  if (newPassword.length < 8) {
    showToast("New password must contain at least 8 characters.", "error");
    return;
  }
  if (newPassword !== confirmPassword) {
    showToast("New password and confirmation do not match.", "error");
    return;
  }
  if (currentPassword === newPassword) {
    showToast("New password must be different from the current password.", "error");
    return;
  }

  const button = $("#changePasswordBtn");
  button.disabled = true;
  try {
    const result = await apiRequest("/me/change-password", {
      method: "POST",
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
    });
    $("#passwordForm").reset();
    showToast(result.message || "Password updated successfully.");
  } catch (error) {
    showToast(error.message, "error");
  } finally {
    button.disabled = false;
  }
}

function signOut() {
  state.token = null;
  state.user = null;
  state.projects = [];
  state.tasks = [];
  state.recurringSchedules = [];
  localStorage.removeItem(TOKEN_KEY);
  $("#loginForm").reset();
  showAuthScreen();
  showLoginPanel();
}

async function bootstrap() {
  if (!state.token) {
    showAuthScreen();
    return;
  }
  try {
    await loadCurrentUser();
    showAppScreen();
    await refreshData();
  } catch (error) {
    state.token = null;
    state.user = null;
    localStorage.removeItem(TOKEN_KEY);
    showAuthScreen();
    setAuthMessage("Your session expired. Please sign in again.", "error");
  }
}

/* Event wiring */
$("#showRegister").addEventListener("click", showRegisterPanel);
$("#showLogin").addEventListener("click", showLoginPanel);
$("#loginForm").addEventListener("submit", handleLogin);
$("#registerForm").addEventListener("submit", handleRegister);
$("#logoutBtn").addEventListener("click", signOut);
$("#taskModalForm").addEventListener("submit", saveTask);
$("#recurringModalForm").addEventListener("submit", saveRecurringSchedule);
$("#recurringFrequency").addEventListener("change", updateRecurringFrequencyFields);
$("#recurringInterval").addEventListener("input", updateRecurringFrequencyFields);
$("#newRecurringBtn").addEventListener("click", openRecurringModal);
$("#addSubtaskBtn").addEventListener("click", addSubtask);
$("#newSubtaskTitle").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    addSubtask();
  }
});
$("#subtaskList").addEventListener("change", (event) => {
  const checkbox = event.target.closest("[data-subtask-toggle]");
  if (checkbox) toggleSubtask(checkbox.dataset.subtaskToggle, checkbox.checked);
});
$("#subtaskList").addEventListener("click", (event) => {
  const button = event.target.closest("[data-subtask-delete]");
  if (button) deleteSubtask(button.dataset.subtaskDelete);
});
$("#projectModalForm").addEventListener("submit", saveProject);
$("#quickAddForm").addEventListener("submit", handleQuickAdd);
$("#profileForm").addEventListener("submit", saveProfile);
$("#passwordForm").addEventListener("submit", changePassword);

$$(".nav-item").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.view)));
$$('[data-go-view]').forEach((button) => button.addEventListener("click", () => switchView(button.dataset.goView)));

["#newTaskTopBtn", "#newTaskPageBtn", "#newCalendarTaskBtn"].forEach((selector) => $(selector).addEventListener("click", () => openTaskModal()));
$("#newProjectPageBtn").addEventListener("click", () => openProjectModal());
$("#exportDashboardBtn").addEventListener("click", exportTasksCsv);
$("#exportReportsBtn").addEventListener("click", exportTasksCsv);
$("#mobileMenuBtn").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
$("#notificationBtn").addEventListener("click", () => {
  switchView("tasks");
  state.taskFilter = "overdue";
  $$(".filter-tab").forEach((button) => button.classList.toggle("active", button.dataset.filter === "overdue"));
  renderTasksView();
});

$$("[data-close-modal]").forEach((button) => button.addEventListener("click", () => closeModal(button.dataset.closeModal)));
$$(".modal-backdrop").forEach((backdrop) => backdrop.addEventListener("click", (event) => {
  if (event.target === backdrop) closeModal(backdrop.id);
}));

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") $$(".modal-backdrop").forEach((modal) => modal.classList.add("is-hidden"));
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    $("#globalSearch").focus();
  }
});

document.addEventListener("click", async (event) => {
  const recurringAction = event.target.closest("[data-recurring-action]");
  if (recurringAction) {
    const scheduleId = recurringAction.dataset.scheduleId;
    if (recurringAction.dataset.recurringAction === "toggle") await toggleRecurringSchedule(scheduleId);
    if (recurringAction.dataset.recurringAction === "delete") await deleteRecurringSchedule(scheduleId);
    return;
  }

  const taskAction = event.target.closest("[data-task-action]");
  if (taskAction) {
    const { taskAction: action, taskId } = taskAction.dataset;
    if (action === "toggle") await toggleTask(taskId);
    if (action === "edit") {
      const task = state.tasks.find((item) => item.id === Number(taskId));
      if (task) openTaskModal(task);
    }
    if (action === "delete") await deleteTask(taskId);
    return;
  }

  const projectAction = event.target.closest("[data-project-action]");
  if (projectAction) {
    const project = state.projects.find((item) => item.id === Number(projectAction.dataset.projectId));
    if (!project) return;
    if (projectAction.dataset.projectAction === "edit") openProjectModal(project);
    if (projectAction.dataset.projectAction === "delete") await deleteProject(project.id);
    return;
  }

  const projectOpen = event.target.closest("[data-project-open-tasks]");
  if (projectOpen) {
    const project = state.projects.find((item) => item.id === Number(projectOpen.dataset.projectOpenTasks));
    if (project) {
      state.taskSearch = "";
      state.taskFilter = "all";
      $("#taskSearchInput").value = "";
      $$(".filter-tab").forEach((button) => button.classList.toggle("active", button.dataset.filter === "all"));
      // Filter by project after switching to the tasks page.
      state.selectedProjectId = project.id;
      switchView("tasks");
      renderTasksView();
    }
  }
});

$$(".filter-tab").forEach((button) => button.addEventListener("click", () => {
  state.taskFilter = button.dataset.filter;
  state.selectedProjectId = null;
  $$(".filter-tab").forEach((item) => item.classList.toggle("active", item === button));
  renderTasksView();
}));

$("#taskSearchInput").addEventListener("input", (event) => {
  state.taskSearch = event.target.value.trim();
  state.selectedProjectId = null;
  renderTasksView();
});

$("#globalSearch").addEventListener("input", (event) => {
  const query = event.target.value.trim();
  switchView("tasks");
  $("#taskSearchInput").value = query;
  state.taskSearch = query;
  state.selectedProjectId = null;
  renderTasksView();
});

$("#taskSort").addEventListener("change", async (event) => {
  if (event.target.value === "priority") await loadPriorityTaskOrder();
  else {
    state.priorityTaskOrder = null;
    renderTasksView();
  }
});

$("#calendarPrevBtn").addEventListener("click", () => {
  state.calendarDate = new Date(state.calendarDate.getFullYear(), state.calendarDate.getMonth() - 1, 1);
  renderCalendar();
});
$("#calendarNextBtn").addEventListener("click", () => {
  state.calendarDate = new Date(state.calendarDate.getFullYear(), state.calendarDate.getMonth() + 1, 1);
  renderCalendar();
});
$("#calendarTodayBtn").addEventListener("click", () => {
  state.calendarDate = new Date();
  renderCalendar();
});

// Kanban board interactions: HTML5 drag-and-drop for desktop, select control for touch/keyboard.
const kanbanBoardElement = $("#kanbanBoard");
kanbanBoardElement.addEventListener("dragstart", (event) => {
  const card = event.target.closest("[data-kanban-card]");
  if (!card) return;
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/plain", card.dataset.taskId);
  card.classList.add("is-dragging");
});

kanbanBoardElement.addEventListener("dragend", (event) => {
  const card = event.target.closest("[data-kanban-card]");
  if (card) card.classList.remove("is-dragging");
  $$(".kanban-dropzone.is-over").forEach((zone) => zone.classList.remove("is-over"));
});

kanbanBoardElement.addEventListener("dragover", (event) => {
  const dropzone = event.target.closest("[data-kanban-dropzone]");
  if (!dropzone) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
  dropzone.classList.add("is-over");
});

kanbanBoardElement.addEventListener("dragleave", (event) => {
  const dropzone = event.target.closest("[data-kanban-dropzone]");
  if (dropzone && !dropzone.contains(event.relatedTarget)) dropzone.classList.remove("is-over");
});

kanbanBoardElement.addEventListener("drop", async (event) => {
  const dropzone = event.target.closest("[data-kanban-dropzone]");
  if (!dropzone) return;
  event.preventDefault();
  dropzone.classList.remove("is-over");
  const taskId = event.dataTransfer.getData("text/plain");
  await moveTaskToStatus(taskId, dropzone.dataset.status);
});

kanbanBoardElement.addEventListener("change", async (event) => {
  const moveSelect = event.target.closest("[data-kanban-move]");
  if (!moveSelect) return;
  await moveTaskToStatus(moveSelect.dataset.taskId, moveSelect.value);
});

$("#kanbanSearchInput").addEventListener("input", renderKanbanBoard);
$("#kanbanProjectFilter").addEventListener("change", renderKanbanBoard);
$("#newBoardTaskBtn").addEventListener("click", () => {
  const projectId = $("#kanbanProjectFilter").value;
  openTaskModal(null, projectId && projectId !== "all" ? projectId : "");
});

initializeTheme();
bootstrap();
