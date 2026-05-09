<?php
// Append to routes/web.php (do not include this file directly).

use App\Http\Controllers\AuroraRoomController;

Route::get('/rooms/{id}', [AuroraRoomController::class, 'show'])
    ->middleware(['auth']); // replace with your real auth middleware
