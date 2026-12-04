// Shared session helpers. Load after config.js.
async function getSignedInUser() {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session) return null;
    // A session can exist before the MFA check is finished.
    const { data: level } = await supabaseClient.auth.mfa.getAuthenticatorAssuranceLevel();
    if (level?.nextLevel === 'aal2' && level.currentLevel !== 'aal2') return null;
    return session.user;
}

async function requireUser() {
    const user = await getSignedInUser();
    if (!user) {
        const page = window.location.pathname.split('/').pop();
        // Cloudflare Pages serves clean URLs, but auth.js allow-lists the .html names.
        const target = page && !page.includes('.') ? `${page}.html` : page;
        window.location.replace(`auth.html?redirect=${encodeURIComponent(target)}`);
    }
    return user;
}

async function updateNav() {
    const authLink = document.getElementById('auth-link');
    const profileLink = document.getElementById('profile-link');
    if (!authLink || !await getSignedInUser()) return;
    if (profileLink) profileLink.style.display = 'inline';
    authLink.textContent = 'LOGOUT';
    authLink.href = '#';
    authLink.addEventListener('click', async (event) => {
        event.preventDefault();
        await supabaseClient.auth.signOut();
        setUserBackground(null);
        window.location.reload();
    });
}

document.addEventListener('DOMContentLoaded', updateNav);

// The signed-in user's background image (set on edit_profile.html) shows on every page.
// It is cached in localStorage so it paints right away, then refreshed from the profile.
// profile.html puts the profile owner's background on top of this when they have one.
const USER_BG_KEY = 'klozet-user-bg';

function setUserBackground(url) {
    let style = document.getElementById('user-background');
    if (!url) {
        localStorage.removeItem(USER_BG_KEY);
        style?.remove();
        return;
    }
    localStorage.setItem(USER_BG_KEY, url);
    if (!style) {
        style = document.createElement('style');
        style.id = 'user-background';
        document.head.appendChild(style);
    }
    const safeUrl = String(url).replace(/["\\\n]/g, encodeURIComponent);
    style.textContent = `body { background-image: url("${safeUrl}"); background-size: cover; background-position: center; background-attachment: fixed; }`;
}

setUserBackground(localStorage.getItem(USER_BG_KEY));

async function refreshUserBackground() {
    const user = await getSignedInUser();
    if (!user) {
        setUserBackground(null);
        return;
    }
    const { data, error } = await supabaseClient
        .from('profiles')
        .select('background_url')
        .eq('id', user.id)
        .maybeSingle();
    if (!error) setUserBackground(data?.background_url || null);
}

document.addEventListener('DOMContentLoaded', refreshUserBackground);

// Links a username to that user's profile page (profile.html?id=<user_id>).
function profileUrl(userId) {
    return `profile.html?id=${encodeURIComponent(userId)}`;
}

// Returns an <a> for a username, or a plain <span> if the post has no user_id.
function makeProfileLink(name, userId) {
    const el = document.createElement(userId ? 'a' : 'span');
    el.textContent = name || 'anon';
    if (userId) {
        el.href = profileUrl(userId);
        el.className = 'profile-name-link';
    }
    return el;
}
