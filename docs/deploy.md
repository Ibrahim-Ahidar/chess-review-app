# Deploy

This page covers how the app runs on the home server, how new code gets deployed, and how to reach it from outside the home network through Cloudflare Tunnel, protected by GitHub login (username allowlist).

## 1. How it runs

1. The app runs as a Docker Compose project named `chess`. The service is `app`. The container name is `chess-app-1`.
2. The app listens on `127.0.0.1:5310` only. Nothing else on the network can reach it directly.
3. Limits: 3 CPUs (`cpus: 3`), `cpu_shares: 256`, and 1536 MB of memory (`mem_limit: 1536m`).
4. Data lives in the Docker volume `chess-data`. The SQLite database is at `/data/chess.db` inside the container.
5. Stockfish engines start on demand. Idle engines are killed after a few minutes (`IDLE_MS`).

## 2. Auto-deploy

1. The server keeps a clone of the repo at `~/apps/chess-review-app`.
2. A cron job runs `deploy/poll-deploy.sh` every minute:

   ```
   * * * * * $HOME/apps/chess-review-app/deploy/poll-deploy.sh >> $HOME/apps/chess-deploy.log 2>&1
   ```

3. The script fetches `origin/main`. If the commit is new, it:
   1. Fast-forwards the clone.
   2. Builds the image with `nice -n 15 docker compose -p chess build app`.
   3. Runs `docker compose -p chess up -d app` if the build worked.
4. If the build fails, the old container keeps running. The script does not retry that commit until `main` moves again.
5. A lock file stops two runs from overlapping.
6. Read the log at `~/apps/chess-deploy.log`.
7. Any push to `main` deploys within 1 to 2 minutes.

Why not a self-hosted GitHub Actions runner: the repo is public. A runner would run code from fork pull requests on the server. The cron poll only pulls commits that were merged into `main`.

## 3. Outside access (Cloudflare Tunnel and GitHub login)

The server already runs a `cloudflared` connector. It is managed from the Cloudflare dashboard, so no tunnel token goes in the repo. The app itself checks the login: only the GitHub users you list can use it. Cloudflare Access is no longer needed.

### Public hostname

1. Open the Cloudflare Zero Trust dashboard.
2. Go to **Networks > Tunnels** and open the tunnel that the server connector uses.
3. Open the **Public hostnames** tab and click **Add a public hostname**.
4. Fill in:
   - **Subdomain**: `chess` (or any name you like).
   - **Domain**: your own domain managed by Cloudflare.
   - **Service type**: `HTTP`.
   - **URL**: `localhost:5310`.
5. Save. The URL `localhost:5310` works because the connector runs in host network mode.
6. WebSockets are on by default. The live engine and the SSE review progress use them.

### GitHub OAuth App

1. Go to github.com/settings/developers and create a new **OAuth App**.
2. **Homepage URL**: `https://<your hostname>`.
3. **Authorization callback URL**: `https://<your hostname>/auth/callback`.
4. Register it, then click **Generate a new client secret**. Copy the client ID and the secret.

### Configure the server

```
ssh <your server>
cd ~/apps/chess-review-app && ./deploy/setup-auth.sh
```

The script asks for the public URL, client ID, client secret and the allowed GitHub usernames (comma separated). It writes `.env` (mode 600, git-ignored), generates a session secret, and restarts only the `chess` app. Until it has run, production answers every request except `/api/health` with 503 "Login not configured".

### Test

1. Open `https://<your hostname>` in a private browser window. You are sent to GitHub to sign in.
2. After login, the app loads. Start a review and check that progress streams.
3. `https://<your hostname>/api/health` works without login. Any other `/api/*` URL returns 401 when signed out.
4. Sign in with a GitHub account that is not in the list. You must see "Not allowed".
5. `https://<your hostname>/auth/logout` signs you out.

## 4. Useful commands

Run these on the server. Use the `chess` project name.

- Follow the app logs:

  ```
  docker compose -p chess logs -f app
  ```

- Check CPU and memory use:

  ```
  docker stats chess-app-1
  ```

- Check the deploy log:

  ```
  tail -n 50 ~/apps/chess-deploy.log
  ```

- Roll back to a good commit:

  1. Find the good commit hash, for example with `git -C ~/apps/chess-review-app log --oneline -10`.
  2. Reset the clone:

     ```
     git -C ~/apps/chess-review-app reset --hard <good sha>
     ```

  3. Rebuild and restart:

     ```
     cd ~/apps/chess-review-app && docker compose -p chess build app && docker compose -p chess up -d app
     ```

  4. Note: the next push to `main` redeploys `main`. To keep the rollback, fix `main` first (revert the bad commit and push), or stop the cron entry while you roll back.
