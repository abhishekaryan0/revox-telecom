module.exports = {
  apps: [
    {
      name: "revox-api",
      script: "dist/server.js",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "1G",
      env: {
        NODE_ENV: "production",
        PORT: 5000,
      },
    },
    {
      name: "revox-smpp",
      script: "dist/smpp-daemon.js",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "500M",
      env: {
        NODE_ENV: "production",
        SMPP_PORT: 2775,
        SMPP_HOST: "0.0.0.0",
      },
    },
    {
      name: "revox-worker",
      script: "dist/worker-daemon.js",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "1G",
      env: {
        NODE_ENV: "production",
      },
    },
  ],
};
