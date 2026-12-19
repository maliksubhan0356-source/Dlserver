# Video Downloader Server

Server par ek baar (Ubuntu):
    apt update && apt install -y ffmpeg python3 unzip
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt install -y nodejs && npm i -g pm2
    curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp && chmod +x /usr/local/bin/yt-dlp

Chalana:
    npm install
    SITE_ORIGIN=https://aapki-site.net PORT=3000 pm2 start dl-server.js --name dl
    pm2 save && pm2 startup

HTTPS (Caddy):  apt install -y caddy
    echo 'aapka-naam.duckdns.org { reverse_proxy localhost:3000 }' > /etc/caddy/Caddyfile && systemctl reload caddy

Website (index.html) ke CFG mein:  dlApi:'https://aapka-naam.duckdns.org'

Zaroori maintenance: yt-dlp har hafte update karein (sites badalti rehti hain):
    (crontab -e)  0 4 * * 1  /usr/local/bin/yt-dlp -U

Optional env:  DL_MAX_MB=200  DL_MAX_MIN=30  DL_CONC=2  YT_COOKIES=/path/cookies.txt
(Instagram/YouTube kabhi login cookies maangte hain: browser se cookies.txt export karke YT_COOKIES mein dein.)
