# Programación segura — `mercadolibre-server`

API REST en Node.js 20 (Express + Sequelize + MySQL) para el proyecto final de Programación Segura.

---

## Despliegue en producción (`VM-BD` y `VM-Backend`)

El despliegue se realiza de forma nativa en **2 máquinas virtuales Ubuntu Server independientes** (en equipos físicos distintos en la misma red local) usando Vagrant + VirtualBox, MySQL Server, Node.js 20 + PM2, Apache2 (solo HTTPS en el puerto `443` con certificado autofirmado) y `ufw`.

Sustituye estos marcadores por los valores reales de tu red durante el proceso:

- `<IP_BD>`: IP de **VM-BD** en red puente (ej. `192.168.1.101`).
- `<IP_BACKEND>`: IP de **VM-Backend** en red puente (ej. `192.168.1.102`).
- `<IP_FRONTEND>`: IP de **VM-Frontend** en red puente (ej. `192.168.1.103`).

---

### 1. Preparar `Vagrantfile` y levantar cada VM

En cada equipo físico, dentro de la carpeta del repositorio, crea tu `Vagrantfile` local copiando la plantilla (el archivo `Vagrantfile` está ignorado en `.gitignore`):

```bash
cp Vagrantfile.example Vagrantfile
```

Edita `Vagrantfile` según el servidor que alojará ese equipo:

- **Para `VM-BD`:**
  - `config.vm.hostname = "vm-bd"`
  - `config.vm.network "public_network", ip: "<IP_BD>"`
  - `vb.name = "mercadolibre-bd"`
  - Línea de provisión:
    ```ruby
    config.vm.provision "shell", path: "deploy/bd/provision-bd.sh", privileged: false
    ```

- **Para `VM-Backend`:**
  - `config.vm.hostname = "vm-backend"`
  - `config.vm.network "public_network", ip: "<IP_BACKEND>"`
  - `vb.name = "mercadolibre-backend"`
  - Línea de provisión:
    ```ruby
    config.vm.provision "shell", path: "deploy/backend/provision-backend.sh", privileged: false
    ```

Levanta la VM y accede por SSH:

```bash
vagrant up
vagrant ssh
```

---

### 2. Configuración de `VM-BD` (`<IP_BD>`)

#### 2.1 Asignar contraseña fuerte a `root` (antes de `mysql_secure_installation`)

```bash
sudo mysql
```

Dentro de `mysql>`:

```sql
ALTER USER 'root'@'localhost' IDENTIFIED WITH mysql_native_password BY 'Contraseña_segura';
FLUSH PRIVILEGES;
EXIT;
```

#### 2.2 Ejecutar `mysql_secure_installation`

```bash
sudo mysql_secure_installation
```

Responde:

- `VALIDATE PASSWORD COMPONENT`: **`Y`** → nivel **`1` (`MEDIUM`)** o **`2` (`STRONG`)**
- Change the password for root?: **`N`** _(o `Y` para revalidarla)_
- Remove anonymous users?: **`Y`**
- Disallow root login remotely?: **`Y`**
- Remove test database and access to it?: **`Y`**
- Reload privilege tables now?: **`Y`**

#### 2.3 Crear base de datos y usuario dedicado no-root (permisos temporales para migraciones)

Copia la plantilla desde `/vagrant` a tu directorio personal y edítala:

```bash
cp /vagrant/deploy/bd/init-bd.sql.example ~/init-bd.sql
nano ~/init-bd.sql
```

En `~/init-bd.sql`, sustituye:

- `user` por el nombre de tu usuario de aplicación (ej. `mercadolibre_user`)
- `IP_BACKEND` por la IP real de `VM-Backend` (ej. `192.168.1.102`)
- `Password` por una contraseña fuerte (mín. 8 caracteres, mayúscula, minúscula, número y símbolo)

Ejecuta el script y verifica las políticas de contraseña:

```bash
sudo mysql -u root -p < ~/init-bd.sql
sudo mysql -u root -p -e "SHOW VARIABLES LIKE 'validate_password%';"
```

_(También puedes entrar con `sudo mysql -u root -p` y correr `source /home/vagrant/init-bd.sql;`.)_

#### 2.4 Habilitar escucha de MySQL en `<IP_BD>`

```bash
sudo nano /etc/mysql/mysql.conf.d/mysqld.cnf
```

Ajusta estas líneas:

```ini
bind-address            = 127.0.0.1,<IP_BD>
mysqlx-bind-address     = 127.0.0.1
```

Reinicia y verifica:

```bash
sudo systemctl restart mysql
sudo ss -tulnp | grep mysql
```

#### 2.5 Activar Firewall `ufw` en `VM-BD`

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow from <IP_BACKEND> to any port 3306 proto tcp
sudo ufw enable
sudo ufw status verbose
```

---

### 3. Configuración de `VM-Backend` (`<IP_BACKEND>`)

#### 3.1 Copiar la CA de MySQL desde `VM-BD` y crear `.env` de producción

Para cifrar la conexión entre `VM-Backend` y `VM-BD` con TLS (manteniendo `caching_sha2_password` en MySQL 8):

1. En **`VM-BD`**, imprime el certificado público CA generado automáticamente por MySQL:
   ```bash
   sudo cat /var/lib/mysql/ca.pem
   ```
2. En **`VM-Backend`**, guarda ese bloque (`-----BEGIN CERTIFICATE-----` hasta `-----END CERTIFICATE-----`) en `~/mercadolibre-server/mysql-ca.pem`:
   ```bash
   cd ~/mercadolibre-server
   nano mysql-ca.pem
   chmod 600 mysql-ca.pem
   ```
3. Genera `JWT_SECRET` y crea `.env`:
   ```bash
   openssl rand -hex 32
   cp .env.example .env
   nano .env
   ```

Configura el archivo `.env` (descomentando las variables de producción, pegando la salida de `openssl rand -hex 32` en `JWT_SECRET` y colocando tus valores reales):

```env
NODE_ENV=production
SERVER_HOST=127.0.0.1
SERVER_PORT=3000
TRUST_PROXY=loopback
CORS_ORIGINS=https://<IP_FRONTEND>

DB_HOST=<IP_BD>
DB_PORT=3306
DB_DATABASE=mercadolibre
DB_USER=<TU_USUARIO_BD>
DB_PASSWORD=<TU_PASSWORD_BD>
DB_SSL_CA=./mysql-ca.pem

FILES_IN_BD=true
JWT_SECRET=<SECRETO_GENERADO_CON_OPENSSL>

# Cuentas iniciales para db:seed:all (política fuerte: mín. 8 chars, máx. 72 bytes UTF-8,
# mayúsculas, minúsculas, números y símbolos; correos distintos)
SEED_ADMIN_EMAIL=admin@uv.mx
SEED_ADMIN_NAME=Administrador ML
SEED_ADMIN_PASSWORD=<PASSWORD_ADMIN_FUERTE>
SEED_USER_EMAIL=usuario@uv.mx
SEED_USER_NAME=Usuario ML
SEED_USER_PASSWORD=<PASSWORD_USER_FUERTE>

LOGIN_RATE_LIMIT_MAX=30
LOGIN_RATE_LIMIT_WINDOW_MS=900000
REGISTRO_RATE_LIMIT_MAX=20
REGISTRO_RATE_LIMIT_WINDOW_MS=900000
```

Restringe permisos sobre `.env`:

```bash
chmod 600 .env
```

#### 3.2 Ejecutar migraciones y seeders hacia `VM-BD`

```bash
NODE_ENV=production npx --yes sequelize-cli db:migrate
NODE_ENV=production npx --yes sequelize-cli db:seed:all
```

\_(Recomendado tras poblar la BD: elimina las 6 líneas `SEED\__`del`.env` para no conservar contraseñas iniciales en texto plano.)\*

#### 3.3 Endurecer permisos en `VM-BD` (mínimo privilegio)

Regresa a **`VM-BD`**, copia la plantilla de endurecimiento, sustituye `user` e `IP_BACKEND` y ejecútala para revocar permisos DDL y dejar solo `SELECT, INSERT, UPDATE, DELETE`:

```bash
cp /vagrant/deploy/bd/hardening-bd.sql.example ~/hardening-bd.sql
nano ~/hardening-bd.sql
sudo mysql -u root -p < ~/hardening-bd.sql
```

_(Recomendado: elimina `~/init-bd.sql` después de ejecutarlo para no dejar la contraseña en disco.)_

#### 3.4 Iniciar la API con PM2 y habilitar arranque automático (en `VM-Backend`)

Ejecuta los comandos de `pm2` **sin `sudo`**:

```bash
cd ~/mercadolibre-server
npm install -g pm2
pm2 start deploy/backend/ecosystem.config.cjs --env production
pm2 list
pm2 startup
```

Copia y ejecuta **exactamente** el comando `sudo env PATH=...` que imprime `pm2 startup`, y enseguida guarda la lista de procesos:

```bash
pm2 save
```

Verifica que Node.js escucha únicamente en loopback (`127.0.0.1:3000`):

```bash
sudo ss -tulnp | grep 3000
curl -I http://127.0.0.1:3000/api/productos
```

#### 3.5 Configurar Apache2 como proxy inverso solo HTTPS (`443`)

```bash
sudo a2enmod ssl proxy proxy_http headers
sudo bash ~/mercadolibre-server/deploy/backend/generar-certificado.sh <IP_BACKEND>
sudo cp ~/mercadolibre-server/deploy/backend/000-default-ssl.conf.example /etc/apache2/sites-available/000-default-ssl.conf
sudo nano /etc/apache2/sites-available/000-default-ssl.conf
```

En `/etc/apache2/sites-available/000-default-ssl.conf`, sustituye `IP_BACKEND` en `ServerName` por la IP real de `VM-Backend`.

Deshabilita completamente el puerto `80`:

```bash
sudo a2dissite 000-default.conf
sudo a2ensite 000-default-ssl.conf
sudo nano /etc/apache2/ports.conf   # comentar la línea: #Listen 80
sudo apache2ctl configtest
sudo systemctl restart apache2
```

#### 3.6 Activar Firewall `ufw` en `VM-Backend` (solo SSH y `443`)

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 'Apache Secure'
sudo ufw enable
sudo ufw status verbose
```

#### 3.7 Compartir el certificado público hacia `VM-Frontend`

Para que `VM-Frontend` valide TLS sin desactivar la verificación de certificados en código, copia únicamente `/etc/ssl/certs/apache-selfsigned.crt` (**nunca** el `.key`) hacia `/usr/local/share/ca-certificates/mercadolibre-backend.crt` en `VM-Frontend` y ejecuta `sudo update-ca-certificates`. Puedes imprimirlo con:

```bash
cat /etc/ssl/certs/apache-selfsigned.crt
```

---

### 4. Verificación y respaldo

1. **Arranque automático tras reinicio (`sudo reboot now` en ambas VMs):**
   - `VM-BD`: `sudo systemctl is-active mysql` → `active`
   - `VM-Backend`: `sudo systemctl is-active apache2 && pm2 list` → `active` y `mercadolibre-server` en `online`
2. **Auditoría de puertos y firewall:**

   ```bash
   sudo netstat -tulnp
   sudo ss -tulnp
   sudo ufw status verbose
   ```

   - `VM-Backend`: puerto `80` ausente, puerto `3000` solo en `127.0.0.1:3000`, puerto `443` en `apache2` y `ufw` únicamente con `OpenSSH` y `Apache Secure`.
   - `VM-BD`: `ufw` únicamente con `OpenSSH` y `3306/tcp` permitido solo desde `<IP_BACKEND>`.

3. **Respaldo lógico nativo de la base de datos (en `VM-BD`):**
   ```bash
   mysqldump -u root -p --single-transaction --routines --triggers mercadolibre > ~/backup_mercadolibre_$(date +%F).sql
   ```
