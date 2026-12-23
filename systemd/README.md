# Daily profile card update

`profile-card.timer` runs `scripts/update-card.mjs` every day at 6:30 AM US Eastern. The job reads
the counts from GitHub, redraws the eight images and pushes them with `stats.json` to
`chore/card-data`, the branch the profile README loads them from. Same numbers, no commit. A failed,
partial or lower read pushes nothing and starts the Orca automation that posts one Slack message.

## Install

Needs Node 22, `git`, a signed-in `gh` and the `orca` CLI. Run as the user that owns them.

1. Create the bot automation that posts the message. `orca slack` works only inside a bot's run, so
   the job starts this one. Its precheck always fails, so its own schedule never posts.

   ```sh
   orca automations create --name "Profile card failed" --bot <bot> --trigger weekly \
     --precheck false --results-to "channel:<channel>" \
     --prompt "Reply with this one line and do nothing else: The daily profile card update failed. The last good card is still up. Log: journalctl --user -u profile-card"
   ```

2. Save its id outside the repo:

   ```sh
   echo "CARD_ALERT_AUTOMATION=<automation id>" > ~/.config/profile-card.env
   ```

3. If `chore/card-data` does not exist yet, create it before `stats.json` leaves `main`, because the
   first run starts from that record. From a checkout of the setup pull request's branch:

   ```sh
   CARD_ALERT_AUTOMATION=<automation id> node scripts/update-card.mjs
   ```

4. Give the job its own checkout of `main` and turn on the timer:

   ```sh
   git clone https://github.com/ericpotter/ericpotter.git ~/.local/share/profile-card
   cp ~/.local/share/profile-card/systemd/profile-card.{service,timer} ~/.config/systemd/user/
   systemctl --user daemon-reload
   systemctl --user enable --now profile-card.timer
   ```

5. Check it:

   ```sh
   systemctl --user start profile-card.service
   journalctl --user -u profile-card -n 20
   systemctl --user list-timers profile-card.timer
   ```
