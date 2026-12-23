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


def _create_account_and_headers(client, name, email, password="StrongPass123"):
    registration = client.post(
        "/users",
        json={"name": name, "email": email, "password": password},
    )
    assert registration.status_code == 201

    login = client.post(
        "/login",
        data={"username": email, "password": password},
    )
    assert login.status_code == 200
    return {
        "Authorization": f"Bearer {login.json()['access_token']}"
    }


def test_authenticated_user_can_read_and_update_own_profile(client):
    headers = _create_account_and_headers(
        client, "Profile User", "profile@example.com"
    )

    profile = client.get("/me", headers=headers)
    assert profile.status_code == 200
    assert profile.json()["name"] == "Profile User"
    assert profile.json()["email"] == "profile@example.com"
    assert "password" not in profile.json()

    updated = client.put(
        "/me",
        json={"name": "Updated Profile User", "email": "updated@example.com"},
        headers=headers,
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Updated Profile User"
    assert updated.json()["email"] == "updated@example.com"


def test_profile_endpoints_require_authentication(client):
    assert client.get("/me").status_code in (401, 403)
    assert client.put(
        "/me",
        json={"name": "No Auth", "email": "noauth@example.com"},
    ).status_code in (401, 403)
    assert client.post(
        "/me/change-password",
        json={"current_password": "StrongPass123", "new_password": "AnotherPass123"},
    ).status_code in (401, 403)


def test_user_cannot_access_or_update_another_profile(client):
    user_a_headers = _create_account_and_headers(
        client, "User A", "usera-profile@example.com"
    )
    user_b_headers = _create_account_and_headers(
        client, "User B", "userb-profile@example.com"
    )

    user_a = client.get("/me", headers=user_a_headers).json()
    response = client.get(f"/users/{user_a['id']}", headers=user_b_headers)
    assert response.status_code == 403

    response = client.put(
        f"/users/{user_a['id']}",
        json={"name": "Changed by B", "email": "changed@example.com"},
        headers=user_b_headers,
    )
    assert response.status_code == 403


def test_profile_update_rejects_duplicate_email(client):
    headers_a = _create_account_and_headers(
        client, "User A", "usera-duplicate@example.com"
    )
    _create_account_and_headers(
        client, "User B", "userb-duplicate@example.com"
    )

    response = client.put(
        "/me",
        json={"name": "User A", "email": "userb-duplicate@example.com"},
        headers=headers_a,
    )
    assert response.status_code == 409


def test_user_can_change_password_with_current_password_verification(client):
    headers = _create_account_and_headers(
        client, "Password User", "password-user@example.com"
    )

    incorrect = client.post(
        "/me/change-password",
        json={"current_password": "WrongPassword123", "new_password": "NewStrongPass123"},
        headers=headers,
    )
    assert incorrect.status_code == 400

    changed = client.post(
        "/me/change-password",
        json={"current_password": "StrongPass123", "new_password": "NewStrongPass123"},
        headers=headers,
    )
    assert changed.status_code == 200

    old_login = client.post(
        "/login",
        data={"username": "password-user@example.com", "password": "StrongPass123"},
    )
    assert old_login.status_code == 401

    new_login = client.post(
        "/login",
        data={"username": "password-user@example.com", "password": "NewStrongPass123"},
    )
    assert new_login.status_code == 200
