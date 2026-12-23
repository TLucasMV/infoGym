FROM node:22-alpine AS web
WORKDIR /src
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api
WORKDIR /src
COPY global.json ./
COPY api/BoraFrango.Api.csproj api/
RUN dotnet restore api/BoraFrango.Api.csproj
COPY api/ api/
COPY --from=web /src/dist/bora-frango/browser api/wwwroot
RUN dotnet publish api/BoraFrango.Api.csproj -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS final
WORKDIR /app
COPY --from=api /app ./

RUN mkdir -p /data && chown app:app /data
ENV ASPNETCORE_URLS=http://+:80 \
    ConnectionStrings__Default="Data Source=/data/infogym.db"
VOLUME /data
EXPOSE 80
USER root
ENTRYPOINT ["dotnet", "BoraFrango.Api.dll"]
