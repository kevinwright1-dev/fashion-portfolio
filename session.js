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
// Each background also has a tone, 'light' or 'dark'. On a light background the
// see-through boxes get a solid fill (html.bg-light rules at the end of style.css)
// so the white text inside them stays readable.
// The URL and tone are cached in localStorage so they paint right away,
// then refreshed from the profile.
const USER_BG_KEY = 'klozet-user-bg';

// Set to true by profile.html when it shows the profile owner's background,
// so the visitor's own background doesn't replace it.
let pageBackgroundLocked = false;

// Puts a background and its tone on this page. Saves nothing.
function applyPageBackground(url, tone) {
    const root = document.documentElement;
    let style = document.getElementById('user-background');
    if (!url) {
        style?.remove();
        root.classList.remove('bg-light');
        return;
    }
    if (!style) {
        style = document.createElement('style');
        style.id = 'user-background';
        document.head.appendChild(style);
    }
    const safeUrl = String(url).replace(/["\\\n]/g, encodeURIComponent);
    style.textContent = `body { background-image: url("${safeUrl}"); background-size: cover; background-position: center; background-attachment: fixed; }`;
    root.classList.toggle('bg-light', tone === 'light');
}

// Saves the signed-in user's background and shows it (unless the page is locked).
function setUserBackground(url, tone) {
    if (url) {
        localStorage.setItem(USER_BG_KEY, JSON.stringify({ url, tone: tone || null }));
    } else {
        localStorage.removeItem(USER_BG_KEY);
    }
    if (!pageBackgroundLocked) applyPageBackground(url, tone);
}

// Shows a background chosen by the page (profile.html: the profile owner's).
function lockPageBackground(url, tone) {
    pageBackgroundLocked = true;
    applyPageBackground(url, tone);
}

function readCachedBackground() {
    const raw = localStorage.getItem(USER_BG_KEY);
    if (!raw) return {};
    try {
        return JSON.parse(raw);
    } catch {
        return { url: raw }; // older cache stored only the URL
    }
}

const cachedBackground = readCachedBackground();
applyPageBackground(cachedBackground.url, cachedBackground.tone);

// Works out whether an image is light or dark.
// Shrinks it to 32x32 on a hidden canvas and averages how bright the pixels look.
// Resolves 'light', 'dark', or null if the image can't be read.
function detectImageTone(src) {
    return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous'; // needed to read pixels from Supabase storage
        img.onload = () => {
            try {
                const size = 32;
                const canvas = document.createElement('canvas');
                canvas.width = size;
                canvas.height = size;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#0a0a0a'; // transparent parts show the site's black
                ctx.fillRect(0, 0, size, size);
                ctx.drawImage(img, 0, 0, size, size);
                const px = ctx.getImageData(0, 0, size, size).data;

                // sRGB value (0-255) -> linear light (0-1)
                const lin = (v) => {
                    v /= 255;
                    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
                };
                let total = 0;
                for (let i = 0; i < px.length; i += 4) {
                    total += 0.2126 * lin(px[i]) + 0.7152 * lin(px[i + 1]) + 0.0722 * lin(px[i + 2]);
                }
                const luminance = total / (px.length / 4);

                // Above ~0.18, white text starts losing contrast against the image.
                resolve(luminance > 0.18 ? 'light' : 'dark');
            } catch {
                resolve(null); // canvas blocked (image server doesn't allow it)
            }
        };
        img.onerror = () => resolve(null);
        img.src = src;
    });
}

async function refreshUserBackground() {
    const user = await getSignedInUser();
    if (!user) {
        setUserBackground(null);
        return;
    }
    const { data, error } = await supabaseClient
        .from('profiles')
        .select('background_url, background_tone')
        .eq('id', user.id)
        .maybeSingle();
    if (error) return;

    const url = data?.background_url || null;
    let tone = data?.background_tone || null;
    // Backgrounds uploaded before tones existed: work it out once and save it
    // to the profile, so every page (and every device) has it from then on.
    if (url && !tone) {
        tone = await detectImageTone(url);
        if (tone) {
            await supabaseClient.from('profiles').update({ background_tone: tone }).eq('id', user.id);
        }
    }
    setUserBackground(url, tone);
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
