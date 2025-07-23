require('dotenv').config();
const sqlite3 = require('sqlite3').verbose();
const { Pool } = require('pg');

// Configuración de PostgreSQL
const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: {
        rejectUnauthorized: false
    }
});

// Conectar a SQLite
const db = new sqlite3.Database('./database.db');

async function migrateSQLiteToPostgreSQL() {
    console.log('🚀 Iniciando migración de SQLite a PostgreSQL...');

    try {
        // 1. Crear tablas en PostgreSQL si no existen
        console.log('📋 Creando tablas en PostgreSQL...');
        
        await pool.query(`
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                username VARCHAR(255) UNIQUE NOT NULL,
                password VARCHAR(255) NOT NULL,
                isAdmin INTEGER DEFAULT 0,
                roles TEXT
            )
        `);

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

        console.log('✅ Tablas creadas en PostgreSQL');

        // 2. Migrar usuarios
        console.log('👥 Migrando usuarios...');
        
        db.all('SELECT * FROM users', async (err, users) => {
            if (err) {
                console.error('❌ Error leyendo usuarios de SQLite:', err);
                return;
            }

            for (const user of users) {
                try {
                    // Verificar si el usuario ya existe
                    const existingUser = await pool.query('SELECT id FROM users WHERE username = $1', [user.username]);
                    
                    if (existingUser.rows.length === 0) {
                        await pool.query(
                            'INSERT INTO users (username, password, isAdmin, roles) VALUES ($1, $2, $3, $4)',
                            [user.username, user.password, user.isAdmin, user.roles]
                        );
                        console.log(`✅ Usuario migrado: ${user.username}`);
                    } else {
                        console.log(`⚠️  Usuario ya existe: ${user.username}`);
                    }
                } catch (error) {
                    console.error(`❌ Error migrando usuario ${user.username}:`, error);
                }
            }
        });

        // 3. Migrar data
        console.log('📊 Migrando datos...');
        
        db.all('SELECT * FROM data', async (err, dataRows) => {
            if (err) {
                console.error('❌ Error leyendo datos de SQLite:', err);
                return;
            }

            for (const row of dataRows) {
                try {
                    await pool.query(
                        'INSERT INTO data (categoria, nombre, descripcion, link, vigencia) VALUES ($1, $2, $3, $4, $5)',
                        [row.categoria, row.nombre, row.descripcion, row.link, row.vigencia]
                    );
                    console.log(`✅ Dato migrado: ${row.nombre}`);
                } catch (error) {
                    console.error(`❌ Error migrando dato ${row.nombre}:`, error);
                }
            }
        });

        setTimeout(() => {
            console.log('🎉 ¡Migración completada!');
            console.log('📝 Revisa que todos los datos se hayan migrado correctamente');
            console.log('🔧 Ahora puedes usar tu aplicación con PostgreSQL');
            process.exit(0);
        }, 3000);

    } catch (error) {
        console.error('❌ Error durante la migración:', error);
        process.exit(1);
    }
}

// Ejecutar migración
migrateSQLiteToPostgreSQL();
