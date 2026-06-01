const form = document.querySelector("#login-form");
const output = document.querySelector("#output");
const turnstileContainer = document.querySelector("#turnstile");

let pendingFlowId = null;

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  await login();
});

async function login(flowId) {
  const response = await postJson("/foundation/auth/login", {
    email: document.querySelector("#email").value,
    password: document.querySelector("#password").value,
    flowId
  });

  if (response.status === "challenge_required") {
    pendingFlowId = response.flowId;
    renderTurnstile(response.challenges[0]);
    print(response);
    return;
  }

  if (response.status === "authenticated") {
    localStorage.setItem("foundation_token", response.token);
  }

  print(response);
}

function renderTurnstile(challenge) {
  turnstileContainer.innerHTML = "";

  if (challenge.type !== "captcha" || challenge.provider !== "turnstile") {
    throw new Error("Unsupported challenge");
  }

  window.turnstile.render(turnstileContainer, {
    sitekey: challenge.siteKey,
    callback: async (token) => {
      const completed = await postJson(`/foundation/auth/challenges/${pendingFlowId}/complete`, {
        type: "captcha",
        provider: "turnstile",
        token
      });

      print(completed);

      if (completed.status === "completed") {
        await login(pendingFlowId);
      }
    }
  });
}

async function postJson(url, body) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify(body)
  });

  return response.json();
}

function print(value) {
  output.textContent = JSON.stringify(value, null, 2);
}
