# Deploy

This page covers how the app runs on the home server, how new code gets deployed, and how to reach it from outside the home network through Cloudflare Tunnel with Cloudflare Access (email login only).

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

## 3. Outside access (Cloudflare Tunnel and Access)

The server already runs a `cloudflared` connector. It is managed from the Cloudflare dashboard, so no tunnel token goes in the repo. Do these steps in the dashboard yourself.

### Public hostname

1. Open the Cloudflare Zero Trust dashboard.
2. Go to **Networks > Tunnels**.
3. Open the tunnel that the server connector uses.
4. Open the **Public hostnames** tab and click **Add a public hostname**.
5. Fill in:
   - **Subdomain**: `chess` (or any name you like).
   - **Domain**: your own domain managed by Cloudflare.
   - **Service type**: `HTTP`.
   - **URL**: `localhost:5310`.
6. Save. The URL `localhost:5310` works because the connector runs in host network mode.
7. WebSockets are on by default. The live engine and the SSE review progress use them, so no extra setting is needed.

### Access policy (email only)

1. In Zero Trust, go to **Access > Applications**.
2. Click **Add an application** and choose **Self-hosted**.
3. Set the application domain to the same hostname from the step above (for example `chess.your-domain.example`).
4. Add a policy:
   - **Action**: `Allow`.
   - **Include**: selector `Emails`, value `your email` (your own address).
5. Save the application.
6. Use the one-time PIN login method. Add it under **Settings > Authentication** if it is not already enabled.

Do not put a real email address or a tunnel token in this repo.

### Test

1. Open `https://chess.your-domain.example` in a private browser window.
2. You should see the Cloudflare Access login page. Ask for a one-time PIN, and enter the PIN sent to your email.
3. After login, the app loads. Start a review and check that progress streams.
4. Open `https://chess.your-domain.example/api/health`. It should return a JSON response with the status.
5. Try the same URL with an email address that is not in the policy. Access must refuse it.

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
