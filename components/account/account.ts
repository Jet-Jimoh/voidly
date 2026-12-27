import { $ } from "../../src/dom";
import { signIn, signUp, signOut, isSignedIn, onAuthChange } from "../../src/auth";
import { PasswordUtility } from "../../utility/password.utility";
import { initFriends } from "./friends";
import { initProfileEditor } from "./profile-edit";

export function initAccountPanel(): void {
    const toggleBtn = $<HTMLButtonElement>(document, "#accountToggle");
    const backdrop = $<HTMLDivElement>(document, "#accountBackdrop");
    const panel = $<HTMLDivElement>(document, "#accountPanel");
    const closeBtn = $<HTMLButtonElement>(document, "#accountClose");

    const signedOutForm = $<HTMLFormElement>(document, "#accountSignedOut");
    const signedInView = $<HTMLDivElement>(document, "#accountSignedIn");
    const usernameInput = $<HTMLInputElement>(document, "#accountUsername");
    const passwordInput = $<HTMLInputElement>(document, "#accountPassword");
    const errorEl = $<HTMLParagraphElement>(document, "#accountError");
    const signInBtn = $<HTMLButtonElement>(document, "#accountSignInBtn");
    const modeInBtn = $<HTMLButtonElement>(document, "#accountModeIn");
    const modeUpBtn = $<HTMLButtonElement>(document, "#accountModeUp");
    const hintEl = $<HTMLParagraphElement>(document, "#accountHint");
    const showPassword = $<HTMLInputElement>(document, "#accountShowPassword");
    const signOutBtn = $<HTMLButtonElement>(document, "#accountSignOutBtn");
    const title = $<HTMLElement>(document, "#accountTitle");
    const me = $<HTMLDivElement>(document, "#accountMe");
    const friendsPane = $<HTMLDivElement>(document, "#accountFriends");
    const profilePane = $<HTMLDivElement>(document, "#accountProfile");
    const tabs = [
        { button: $<HTMLButtonElement>(document, "#accountTabFriends"), pane: friendsPane },
        { button: $<HTMLButtonElement>(document, "#accountTabProfile"), pane: profilePane },
    ];
    let creating = false; // the signed-out form is on "Create account"

    function isOpen(): boolean {
        return panel.classList.contains("open");
    }

    function showAccountError(msg: string): void {
        errorEl.textContent = msg;
        errorEl.classList.remove("menu-hidden");
    }

    function clearAccountError(): void {
        errorEl.textContent = "";
        errorEl.classList.add("menu-hidden");
    }

    function showTab(pane: HTMLElement): void {
        for (const t of tabs) {
            const on = t.pane === pane;
            t.pane.classList.toggle("menu-hidden", !on);
            t.button.setAttribute("aria-selected", String(on));
        }
    }

    /** Switches the signed-out form between signing in and making an account. */
    function setCreating(on: boolean): void {
        creating = on;
        modeInBtn.setAttribute("aria-selected", String(!on));
        modeUpBtn.setAttribute("aria-selected", String(on));
        signInBtn.textContent = on ? "Create account" : "Sign in";
        hintEl.textContent = on
            ? "Pick a username and a password with at least 8 characters, a capital letter, a number and a symbol."
            : "Sign in to play with friends, keep your progress on every device and join the leaderboards.";
        passwordInput.autocomplete = on ? "new-password" : "current-password";
        clearAccountError();
    }

    function renderAccount(): void {
        const signedIn = isSignedIn();
        signedOutForm.classList.toggle("menu-hidden", signedIn);
        signedInView.classList.toggle("menu-hidden", !signedIn);
        title.classList.toggle("menu-hidden", signedIn);
        me.classList.toggle("menu-hidden", !signedIn);
        if (!signedIn) {
            clearAccountError();
            showTab(friendsPane);
        }
    }

    function setAccountFormBusy(busy: boolean): void {
        for (const b of [signInBtn, modeInBtn, modeUpBtn]) b.disabled = busy;
    }

    async function handleSignIn(event: Event): Promise<void> {
        event.preventDefault();
        if (creating) return handleSignUp();
        clearAccountError();
        setAccountFormBusy(true);
        const result = await signIn(usernameInput.value.trim(), passwordInput.value);
        setAccountFormBusy(false);
        if (result.success) {
            clearPassword();
        } else {
            showAccountError(result.msg ?? "Sign in failed");
        }
    }

    async function handleSignUp(): Promise<void> {
        clearAccountError();
        const username = usernameInput.value.trim();
        const password = passwordInput.value;

        if (!username) {
            showAccountError("Type a username first.");
            return;
        }

        const passwordMessage = PasswordUtility.insecurePasswordMessage(password);
        if (passwordMessage) {
            showAccountError(passwordMessage);
            return;
        }

        setAccountFormBusy(true);
        const result = await signUp(username, password);
        setAccountFormBusy(false);
        if (result.success) {
            clearPassword();
        } else {
            showAccountError(result.msg ?? "Could not create account");
        }
    }

    function clearPassword(): void {
        passwordInput.value = "";
        passwordInput.type = "password";
        showPassword.checked = false;
    }

    function handleSignOut(): void {
        signOut();
        usernameInput.value = "";
        clearPassword();
        setCreating(false);
    }

    function openPanel(): void {
        panel.classList.add("open");
        backdrop.classList.add("visible");
        panel.setAttribute("aria-hidden", "false");
        document.body.classList.add("account-open");
        // Someone's waiting for an answer: show that first.
        if (!$<HTMLElement>(document, "#accountBadge").classList.contains("menu-hidden")) showTab(friendsPane);
        friendsHook()?.(true);
    }

    function closePanel(): void {
        panel.classList.remove("open");
        backdrop.classList.remove("visible");
        panel.setAttribute("aria-hidden", "true");
        document.body.classList.remove("account-open");
        friendsHook()?.(false);
    }

    const friendsHook = (): ((open: boolean) => void) | undefined => (panel as HTMLElement & { onOpenChange?: (open: boolean) => void }).onOpenChange;

    toggleBtn.addEventListener("click", () => (isOpen() ? closePanel() : openPanel()));
    closeBtn.addEventListener("click", closePanel);
    backdrop.addEventListener("click", closePanel);
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && isOpen()) closePanel();
    });

    signedOutForm.addEventListener("submit", handleSignIn);
    modeInBtn.addEventListener("click", () => setCreating(false));
    modeUpBtn.addEventListener("click", () => setCreating(true));
    showPassword.addEventListener("change", () => { passwordInput.type = showPassword.checked ? "text" : "password"; });
    for (const t of tabs) t.button.addEventListener("click", () => showTab(t.pane));
    signOutBtn.addEventListener("click", handleSignOut);
    onAuthChange(renderAccount);
    document.addEventListener("voidly-close-panels", () => {
        if (isOpen()) closePanel();
    });
    initFriends(panel, friendsPane, isOpen);
    initProfileEditor(panel, profilePane);

    setCreating(false);
    renderAccount();
}
