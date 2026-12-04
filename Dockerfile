FROM node:22-alpine AS web
WORKDIR /src
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM mcr.microsoft.com/dotnet/sdk:10.0 AS api
WORKDIR /src
COPY global.json ./
COPY api/InfoGym.Api.csproj api/
RUN dotnet restore api/InfoGym.Api.csproj
COPY api/ api/
COPY --from=web /src/dist/InfoGym/browser api/wwwroot
RUN dotnet publish api/InfoGym.Api.csproj -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS final
WORKDIR /app
COPY --from=api /app ./

RUN mkdir -p /data && chown app:app /data
ENV ASPNETCORE_URLS=http://+:3000 \
    ConnectionStrings__Default="Data Source=/data/infogym.db"
VOLUME /data
EXPOSE 3000
USER app
ENTRYPOINT ["dotnet", "InfoGym.Api.dll"]
