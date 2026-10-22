def test_home_endpoint(client):
    response = client.get("/")

    assert response.status_code == 200
    assert response.json()["message"] == "TaskFlow API is running"


def test_tasks_require_authentication(client):
    response = client.get("/tasks")

    assert response.status_code in (401, 403)


def test_login_rejects_invalid_credentials(client):
    response = client.post(
        "/login",
        data={
            "username": "missing@example.com",
            "password": "WrongPassword123"
        }
    )

    assert response.status_code == 401


def test_projects_require_authentication(client):
    response = client.get("/projects")

    assert response.status_code in (401, 403)



def test_user_can_register_and_login(client):
    registration = client.post(
        "/users",
        json={
            "name": "Test User",
            "email": "testuser@example.com",
            "password": "StrongPass123",
        },
    )

    assert registration.status_code == 201
    assert registration.json()["email"] == "testuser@example.com"

    login = client.post(
        "/login",
        data={
            "username": "testuser@example.com",
            "password": "StrongPass123",
        },
    )

    assert login.status_code == 200
    assert login.json()["access_token"]
    assert login.json()["token_type"] == "bearer"


def test_authenticated_user_can_create_project_and_task(client):
    registration = client.post(
        "/users",
        json={
            "name": "Project Tester",
            "email": "projecttester@example.com",
            "password": "StrongPass123",
        },
    )
    assert registration.status_code == 201

    login = client.post(
        "/login",
        data={
            "username": "projecttester@example.com",
            "password": "StrongPass123",
        },
    )
    assert login.status_code == 200

    headers = {
        "Authorization": f"Bearer {login.json()['access_token']}"
    }

    project_response = client.post(
        "/projects",
        json={
            "name": "Test Project",
            "description": "Created by an API test",
        },
        headers=headers,
    )
    assert project_response.status_code == 201

    project_id = project_response.json()["id"]

    task_response = client.post(
        "/tasks",
        json={
            "title": "Test Task",
            "description": "Verify task creation",
            "status": "pending",
            "priority": "high",
            "project_id": project_id,
        },
        headers=headers,
    )

    assert task_response.status_code == 201
    assert task_response.json()["title"] == "Test Task"
    assert task_response.json()["project_id"] == project_id


def test_user_cannot_access_another_users_project(client):
    def create_user_and_login(name, email):
        client.post(
            "/users",
            json={
                "name": name,
                "email": email,
                "password": "StrongPass123",
            },
        )
        response = client.post(
            "/login",
            data={
                "username": email,
                "password": "StrongPass123",
            },
        )
        assert response.status_code == 200
        return {
            "Authorization": f"Bearer {response.json()['access_token']}"
        }

    user_a_headers = create_user_and_login(
        "User A", "usera@example.com"
    )
    user_b_headers = create_user_and_login(
        "User B", "userb@example.com"
    )

    project_response = client.post(
        "/projects",
        json={
            "name": "Private Project",
            "description": "Belongs to User A",
        },
        headers=user_a_headers,
    )
    assert project_response.status_code == 201

    project_id = project_response.json()["id"]

    response = client.get(
        f"/projects/{project_id}",
        headers=user_b_headers,
    )

    assert response.status_code in (403, 404)
