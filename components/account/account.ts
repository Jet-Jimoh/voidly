import { $ } from "../../src/dom";
import { signIn, signUp, signOut, isSignedIn, getCurrentUser, onAuthChange } from "../../src/auth";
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
    const signUpBtn = $<HTMLButtonElement>(document, "#accountSignUpBtn");
    const signOutBtn = $<HTMLButtonElement>(document, "#accountSignOutBtn");
    const usernameDisplay = $<HTMLElement>(document, "#accountUsernameDisplay");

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

    function renderAccount(): void {
        const signedIn = isSignedIn();
        signedOutForm.classList.toggle("menu-hidden", signedIn);
        signedInView.classList.toggle("menu-hidden", !signedIn);
        usernameDisplay.textContent = getCurrentUser()?.username ?? "";
        if (!signedIn) clearAccountError();
    }

    function setAccountFormBusy(busy: boolean): void {
        signInBtn.disabled = busy;
        signUpBtn.disabled = busy;
    }

    async function handleSignIn(event: Event): Promise<void> {
        event.preventDefault();
        clearAccountError();
        setAccountFormBusy(true);
        const result = await signIn(usernameInput.value.trim(), passwordInput.value);
        setAccountFormBusy(false);
        if (result.success) {
            passwordInput.value = "";
        } else {
            showAccountError(result.msg ?? "Sign in failed");
        }
    }

    async function handleSignUp(): Promise<void> {
        clearAccountError();
        const username = usernameInput.value.trim();
        const password = passwordInput.value;

        if (!username) {
            showAccountError("username is required");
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
            passwordInput.value = "";
        } else {
            showAccountError(result.msg ?? "Could not create account");
        }
    }

    function handleSignOut(): void {
        signOut();
        usernameInput.value = "";
        passwordInput.value = "";
    }

    function openPanel(): void {
        panel.classList.add("open");
        backdrop.classList.add("visible");
        panel.setAttribute("aria-hidden", "false");
        document.body.classList.add("account-open");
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
    signUpBtn.addEventListener("click", handleSignUp);
    signOutBtn.addEventListener("click", handleSignOut);
    onAuthChange(renderAccount);
    document.addEventListener("voidly-close-panels", () => {
        if (isOpen()) closePanel();
    });
    initFriends(panel, signedInView, isOpen);
    initProfileEditor(panel, signedInView);

    renderAccount();
}
