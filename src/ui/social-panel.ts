/**
 * Social panel — local profile + sign-in/friends/DM for the AR world.
 * Honest fallback: with no Supabase config, the panel shows local profile and local mode only.
 */
import { SocialWiring } from '../social/wiring.ts';

interface Elements { [id: string]: HTMLElement | null; }

export class SocialPanel {
  private social = new SocialWiring();
  private elements: Elements = {};

  constructor(root: HTMLElement) {
    const ids = [
      'btn-social', 'social-panel', 'social-close', 'social-avatar', 'social-name', 'social-status',
      'social-signin-form', 'social-email', 'social-password', 'social-signin', 'social-signup',
      'social-friends', 'social-dm', 'social-dm-input', 'social-send', 'social-error', 'social-signout',
    ];
    for (const id of ids) this.elements[id] = root.querySelector(`#${id}`);
    this.bind();
  }

  private bind() {
    const $ = (id: string) => this.elements[id] as HTMLElement | null;

    $('btn-social')?.addEventListener('click', () => {
      const panel = $('social-panel');
      if (!panel) return;
      panel.hidden = !panel.hidden;
      if (!panel.hidden) this.render();
    });

    $('social-close')?.addEventListener('click', () => {
      const panel = $('social-panel');
      if (panel) panel.hidden = true;
    });

    $('social-signin')?.addEventListener('click', async () => {
      const email = ($('social-email') as HTMLInputElement | null)?.value.trim() ?? '';
      const password = ($('social-password') as HTMLInputElement | null)?.value ?? '';
      const err = await this.social.signIn(email, password);
      if (!err) await this.social.syncProfile(this.social.state.profile.displayName);
      this.setError(err);
      await this.render();
    });

    $('social-signup')?.addEventListener('click', async () => {
      const email = ($('social-email') as HTMLInputElement | null)?.value.trim() ?? '';
      const password = ($('social-password') as HTMLInputElement | null)?.value ?? '';
      const err = await this.social.signUp(email, password);
      if (!err) await this.social.syncProfile(this.social.state.profile.displayName);
      this.setError(err);
      await this.render();
    });

    $('social-signout')?.addEventListener('click', async () => {
      await this.social.signOut();
      this.setError(null);
      await this.render();
    });

    $('social-send')?.addEventListener('click', async () => {
      const sendBtn = $('social-send') as HTMLButtonElement | null;
      const friendId = sendBtn?.dataset.friendId;
      const input = $('social-dm-input') as HTMLInputElement | null;
      const body = input?.value.trim();
      if (!friendId || !body) return;
      const err = await this.social.sendDm(friendId, body);
      this.setError(err);
      if (!err && input) input.value = '';
      await this.render();
    });

    $('social-friends')?.addEventListener('click', (e) => {
      const row = (e.target as HTMLElement).closest('[data-friend-id]');
      const id = row?.getAttribute('data-friend-id');
      if (!id) return;
      const send = $('social-send') as HTMLButtonElement | null;
      if (send) send.dataset.friendId = id;
      const dm = $('social-dm');
      if (dm) dm.hidden = false;
    });

    void this.render();
  }

  private setError(msg: string | null) {
    const errEl = this.elements['social-error'];
    if (errEl) errEl.textContent = msg ?? '';
  }

  async render(): Promise<void> {
    const profile = this.social.state.profile;
    const avatar = this.elements['social-avatar'];
    const name = this.elements['social-name'];
    const status = this.elements['social-status'];
    const signinForm = this.elements['social-signin-form'];
    const friends = this.elements['social-friends'];
    const signout = this.elements['social-signout'];
    const error = this.elements['social-error'];

    if (avatar) {
      avatar.textContent = profile.displayName.charAt(0).toUpperCase() || 'V';
      avatar.style.setProperty('--accent', profile.accent);
    }
    if (name) name.textContent = profile.displayName;
    if (status) status.textContent = this.social.state.signedIn
      ? 'Signed in — visible to accepted friends'
      : 'Local mode — sign in to share';
    if (signinForm) signinForm.hidden = this.social.state.signedIn;
    if (signout) signout.hidden = !this.social.state.signedIn;
    if (error) error.textContent = this.social.state.error ?? '';

    if (friends) {
      if (this.social.state.signedIn) {
        const list = await this.social.listFriends();
        friends.textContent = '';
        for (const f of (list ?? [])) {
          const row = document.createElement('div');
          row.className = 'friend-row';
          row.dataset.friendId = f.id;
          row.textContent = f.display_name;
          friends.appendChild(row);
        }
        if (list && list.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'friend-row friend-empty';
          empty.textContent = 'No accepted friends yet';
          friends.appendChild(empty);
        }
        friends.hidden = false;
      } else {
        friends.textContent = '';
        friends.hidden = true;
      }
    }
  }
}
