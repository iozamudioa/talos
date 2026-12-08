FROM nginx:alpine
COPY web/ /usr/share/nginx/html/
COPY default.conf.template /etc/nginx/templates/default.conf.template
