# syntax=docker/dockerfile:1.7
# Aurora Realtime — reference apps (static HTML).
#
# Serves examples/ (webinar, lms-classroom, support-widget, creator-livestream)
# from a single nginx with a directory landing page.

FROM nginx:alpine
COPY examples /usr/share/nginx/html
# macOS often preserves owner-only permissions through COPY, which makes
# nginx (running as the `nginx` user) 403 on every static file. Force
# world-readable + traversable, then turn on autoindex for the landing page.
RUN chmod -R a+rX /usr/share/nginx/html && \
    sed -i 's/index  index.html index.htm;/index  index.html;\n        autoindex on;/' /etc/nginx/conf.d/default.conf
EXPOSE 80
