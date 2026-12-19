// On your phone this automatically points to your PC's IP (same Wi-Fi).
// For production, set VITE_API_URL in a .env file.
const API_URL =
  import.meta.env.VITE_API_URL || `http://${window.location.hostname}:5000`;

export async function api(path, { method = "GET", body, token } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}/api${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error("Unable to connect to server");
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(data.message || "Something went wrong"), {
      status: res.status,
    });
  }
  return data;
}
