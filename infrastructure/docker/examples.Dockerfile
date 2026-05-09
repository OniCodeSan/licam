# syntax=docker/dockerfile:1.7
# Aurora Realtime — reference apps (static HTML).
#
# Serves examples/ (webinar, lms-classroom, support-widget, creator-livestream)
# from a single nginx with a directory landing page.

FROM nginx:alpine
COPY examples /usr/share/nginx/html
# Auto-index so visiting the bare host shows the four reference apps.
RUN sed -i 's/index  index.html index.htm;/index  index.html;\n        autoindex on;/' /etc/nginx/conf.d/default.conf
EXPOSE 80
