require('dotenv').config(); // Cargar variables de entorno
const express = require('express');
const session = require('express-session');
const { Pool } = require('pg');
const bodyParser = require('body-parser');
const Swal = require('sweetalert2');

const app = express();
const PORT = process.env.PORT || 3000;

// Configuración de PostgreSQL
const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: {
        rejectUnauthorized: false // Necesario para Railway y otras plataformas cloud
    }
});

// Configuración de SweetAlert2
const SwalMixin = Swal.mixin({
    toast: true,
    position: 'top-end',
    showConfirmButton: false,
    timer: 3000,
    timerProgressBar: true,
    didOpen: (toast) => {
        toast.addEventListener('mouseenter', Swal.stopTimer);
        toast.addEventListener('mouseleave', Swal.resumeTimer);
    }
});

// Configurar middleware
app.set('view engine', 'ejs'); // Motor de plantillas EJS
app.use(express.static('public')); // Carpeta para archivos estáticos
app.use(bodyParser.urlencoded({ extended: true })); // Parsear body de las peticiones POST

// Configurar middleware para manejar sesiones
app.use(session({
    secret: process.env.SESSION_SECRET || 'secret-key', // Usar variable de entorno
    resave: false,
    saveUninitialized: true,
}));

// Conectar a la base de datos PostgreSQL y crear tablas si no existen
async function initializeDatabase() {
    try {
        // Crear tabla users si no existe
        await pool.query(`
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                username VARCHAR(255) UNIQUE NOT NULL,
                password VARCHAR(255) NOT NULL,
                isAdmin INTEGER DEFAULT 0,
                roles TEXT
            )
        `);

        // Crear tabla data si no existe
        await pool.query(`
            CREATE TABLE IF NOT EXISTS data (
                id SERIAL PRIMARY KEY,
                categoria VARCHAR(255),
                nombre VARCHAR(255),
                descripcion TEXT,
                link TEXT,
                vigencia VARCHAR(255)
            )
        `);

        console.log('Base de datos PostgreSQL inicializada correctamente');
    } catch (err) {
        console.error('Error inicializando la base de datos:', err);
    }
}

// Inicializar la base de datos al arrancar
initializeDatabase();

// Middleware para verificar si el usuario está autenticado
function requireLogin(req, res, next) {
    if (req.session.userId) {
        next(); // Permitir acceso si el usuario está autenticado
    } else {
        res.redirect('/login'); // Redirigir al inicio de sesión si no hay sesión activa
    }
}

// Middleware para verificar si el usuario es administrador
function requireAdmin(req, res, next) {
    if (req.session.userId) {
        pool.query('SELECT isAdmin FROM users WHERE id = $1', [req.session.userId])
            .then(result => {
                const user = result.rows[0];
                if (user && user.isadmin === 1) {
                    next(); // Permitir acceso si es administrador
                } else {
                    res.send('Acceso denegado');
                }
            })
            .catch(err => {
                console.error(err);
                res.send('Error del servidor');
            });
    } else {
        res.redirect('/login'); // Redirigir al inicio de sesión si no hay sesión activa
    }
}

// Rutas
app.get('/', requireLogin, async (req, res) => {
    try {
        let query = 'SELECT * FROM data';
        let params = [];
        
        if (!req.session.isAdmin) {
            const roles = req.session.roles.map(role => `'${role.trim()}'`).join(',');
            if (roles) {
                query += ` WHERE categoria IN (${roles})`;
            }
        }
        
        const result = await pool.query(query, params);
        const isAdmin = req.session.isAdmin === 1;
        res.render('index', { data: result.rows, isAdmin });
    } catch (err) {
        console.error(err);
        res.send('Error del servidor');
    }
});

app.get('/edit/:id', requireAdmin, async (req, res) => {
    try {
        const id = req.params.id;
        const result = await pool.query('SELECT * FROM data WHERE id = $1', [id]);
        if (result.rows.length > 0) {
            res.render('edit', { item: result.rows[0] });
        } else {
            res.send('Elemento no encontrado');
        }
    } catch (err) {
        console.error(err);
        res.send('Error del servidor');
    }
});

app.post('/edit/:id', requireAdmin, async (req, res) => {
    try {
        const id = req.params.id;
        const { categoria, nombre, descripcion, link, vigencia } = req.body;
        await pool.query(
            'UPDATE data SET categoria = $1, nombre = $2, descripcion = $3, link = $4, vigencia = $5 WHERE id = $6',
            [categoria, nombre, descripcion, link, vigencia, id]
        );
        res.redirect('/');
    } catch (err) {
        console.error(err);
        res.send('Error del servidor');
    }
});

app.get('/new', requireAdmin, (req, res) => {
    res.render('new');
});

app.post('/new', requireAdmin, async (req, res) => {
    try {
        const { categoria, nombre, descripcion, link, vigencia } = req.body;
        await pool.query(
            'INSERT INTO data (categoria, nombre, descripcion, link, vigencia) VALUES ($1, $2, $3, $4, $5)',
            [categoria, nombre, descripcion, link, vigencia]
        );
        res.redirect('/');
    } catch (err) {
        console.error(err);
        res.send('Error del servidor');
    }
});

app.get('/login', (req, res) => {
    // Ya no necesitamos obtener los usuarios para mostrar en el select
    res.render('login');
});

app.post('/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        const result = await pool.query('SELECT * FROM users WHERE username = $1 AND password = $2', [username, password]);
        
        if (result.rows.length > 0) {
            const user = result.rows[0];
            req.session.userId = user.id;
            req.session.isAdmin = user.isadmin;
            req.session.roles = user.roles ? user.roles.split(',') : [];
            res.redirect('/');
        } else {
            res.redirect('/login');
        }
    } catch (err) {
        console.error(err);
        res.send('Error del servidor');
    }
});

app.get('/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            console.error(err);
        }
        res.redirect('/');
    });
});

app.get('/admin_roles', requireAdmin, async (req, res) => {
    try {
        // Obtener todas las categorías disponibles desde la tabla 'data'
        const categoriesResult = await pool.query('SELECT DISTINCT categoria FROM data');
        
        // Obtener todos los usuarios y sus roles
        const usersResult = await pool.query('SELECT id, username, roles, isAdmin FROM users');
        
        // Convertir roles de string separado por comas a array
        const users = usersResult.rows.map(user => {
            if (user.roles) {
                user.roles = user.roles.split(',').map(role => role.trim());
            } else {
                user.roles = [];
            }
            user.rolesText = user.roles.join(', ');
            return user;
        });
        
        res.render('admin_roles', { 
            users, 
            categories: categoriesResult.rows, 
            successMessage: req.session.successMessage,
            errorMessage: req.session.errorMessage 
        });
        
        // Limpiar los mensajes después de mostrarlos
        req.session.successMessage = null;
        req.session.errorMessage = null;
    } catch (err) {
        console.error(err);
        res.send('Error del servidor');
    }
});

// Ruta para modificar roles de usuarios
app.post('/admin_roles/update', requireAdmin, async (req, res) => {
    try {
        const { userId, newRoles } = req.body;

        // Verificar si newRoles es un array y procesarlo correctamente
        let rolesString;
        if (Array.isArray(newRoles)) {
            rolesString = newRoles.join(',');
        } else if (typeof newRoles === 'string') {
            rolesString = newRoles;
        } else {
            rolesString = '';
        }

        await pool.query('UPDATE users SET roles = $1 WHERE id = $2', [rolesString, userId]);
        req.session.successMessage = 'Roles actualizados correctamente';
        res.redirect('/admin_roles');
    } catch (err) {
        console.error(err);
        req.session.errorMessage = 'Error al actualizar roles';
        res.redirect('/admin_roles');
    }
});

// Ruta para mostrar el formulario de crear nuevo usuario
app.get('/admin_roles/new_user', requireAdmin, async (req, res) => {
    try {
        // Obtener todas las categorías disponibles
        const result = await pool.query('SELECT DISTINCT categoria FROM data');
        res.render('new_user', { 
            categories: result.rows, 
            errorMessage: req.session.errorMessage 
        });
        req.session.errorMessage = null;
    } catch (err) {
        console.error(err);
        res.send('Error del servidor');
    }
});

// Ruta para crear un nuevo usuario
app.post('/admin_roles/new_user', requireAdmin, async (req, res) => {
    try {
        const { username, password, confirmPassword, isAdmin, roles } = req.body;
        
        // Validaciones
        if (!username || !password || !confirmPassword) {
            req.session.errorMessage = 'Todos los campos son obligatorios';
            return res.redirect('/admin_roles/new_user');
        }
        
        if (password !== confirmPassword) {
            req.session.errorMessage = 'Las contraseñas no coinciden';
            return res.redirect('/admin_roles/new_user');
        }
        
        if (password.length < 4) {
            req.session.errorMessage = 'La contraseña debe tener al menos 4 caracteres';
            return res.redirect('/admin_roles/new_user');
        }
        
        // Verificar si el usuario ya existe
        const existingUser = await pool.query('SELECT id FROM users WHERE username = $1', [username]);
        
        if (existingUser.rows.length > 0) {
            req.session.errorMessage = 'El nombre de usuario ya existe';
            return res.redirect('/admin_roles/new_user');
        }
        
        // Procesar roles
        let rolesString = '';
        if (roles) {
            if (Array.isArray(roles)) {
                rolesString = roles.join(',');
            } else if (typeof roles === 'string') {
                rolesString = roles;
            }
        }
        
        // Crear el nuevo usuario
        const adminValue = isAdmin ? 1 : 0;
        await pool.query(
            'INSERT INTO users (username, password, isAdmin, roles) VALUES ($1, $2, $3, $4)', 
            [username, password, adminValue, rolesString]
        );
        
        req.session.successMessage = `Usuario "${username}" creado exitosamente`;
        res.redirect('/admin_roles');
    } catch (err) {
        console.error(err);
        req.session.errorMessage = 'Error al crear el usuario';
        res.redirect('/admin_roles/new_user');
    }
});

// Ruta para eliminar un usuario
app.post('/admin_roles/delete_user/:id', requireAdmin, async (req, res) => {
    try {
        const userId = req.params.id;
        
        // Verificar que no se esté eliminando a sí mismo
        if (parseInt(userId) === req.session.userId) {
            req.session.errorMessage = 'No puedes eliminar tu propio usuario';
            return res.redirect('/admin_roles');
        }
        
        // Obtener el nombre del usuario antes de eliminarlo
        const userResult = await pool.query('SELECT username FROM users WHERE id = $1', [userId]);
        
        if (userResult.rows.length === 0) {
            req.session.errorMessage = 'Usuario no encontrado';
            return res.redirect('/admin_roles');
        }
        
        const user = userResult.rows[0];
        
        // Eliminar el usuario
        await pool.query('DELETE FROM users WHERE id = $1', [userId]);
        
        req.session.successMessage = `Usuario "${user.username}" eliminado exitosamente`;
        res.redirect('/admin_roles');
    } catch (err) {
        console.error(err);
        req.session.errorMessage = 'Error al eliminar el usuario';
        res.redirect('/admin_roles');
    }
});

// Middleware para agregar información de autenticación a las vistas
app.use((req, res, next) => {
    res.locals.isAuthenticated = !!req.session.userId;
    next();
});


// Iniciar el servidor
app.listen(PORT, () => {
    console.log(`Servidor corriendo en http://localhost:${PORT}`);
});

