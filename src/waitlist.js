const waitlistForm = document.querySelector("#waitlist-form");
const plans = document.querySelector("#plans");
const nameField = document.querySelector("#waitlist-name");
const joinButton = waitlistForm.querySelector('button[type="submit"]');
const status = document.querySelector("#waitlist-status");
const selectedPlan = () => plans.querySelector('input[name="plan"]:checked');
const saveErrors = {
  "permission-denied": "Firestore rejected the entry. Check that the updated waitlist rule is published.",
  "unavailable": "Couldn't reach Firestore. Check your connection and try again."
};
let saving = false;

function updateJoinButton() {
  joinButton.disabled = saving || !selectedPlan() || !nameField.value.trim();
}

waitlistForm.addEventListener("input", updateJoinButton);
window.addEventListener("pageshow", updateJoinButton);
updateJoinButton();

waitlistForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const plan = selectedPlan()?.value;
  const name = nameField.value.trim();
  if (saving || !plan || !name) return;

  saving = true;
  plans.disabled = nameField.disabled = true;
  updateJoinButton();
  status.textContent = "Saving your waitlist entry…";
  try {
    await saveWaitlistPlan(plan, name);
    status.textContent = "You're on the waitlist!";
    waitlistForm.reset();
  } catch (error) {
    const code = error.code ?? error.name ?? "unknown";
    status.textContent = saveErrors[code] ?? `Your entry couldn't be saved (${code}). Please try again.`;
    console.warn("Wiggle Room waitlist write failed:", code);
  } finally {
    saving = false;
    plans.disabled = nameField.disabled = false;
    updateJoinButton();
  }
});
