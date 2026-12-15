module.exports = {
  apps: [{
    name: "dude",
    cwd: __dirname,
    script: "./dist/index.js",
    instances: 1,
    exec_mode: "fork",
    autorestart: true
  }]
};
